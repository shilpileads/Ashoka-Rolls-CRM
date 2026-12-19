import fs from "node:fs";
import { query, run } from "../db";

/**
 * Two tools for the chat: read the attachments of a mail (scanned PDFs / photos are read with vision), and work out which enquiry / quotation a PO or other document most likely belongs to
 * from the EVIDENCE in it (the amount against each quotation with and without GST, roller sizes, wording, recency), never from a reference number alone: in this business POs usually arrive as brand-new mails
 * with no reference, the enquiry may never have been on email, and a quotation may never have been sent by mail.
 */
const KEY = () => process.env.ANTHROPIC_API_KEY?.trim();
const VISION_MODEL = () => process.env.ANTHROPIC_READ_MODEL?.trim() || "claude-haiku-4-5-20251001";

type Mail = { id: string; thread_hex: string | null; client_id: number | null; subject: string | null; from_addr: string | null; sent_at: string; body_text: string | null; enquiry_id: number | null };
type Att = { id: number; email_key: string; filename: string; saved_path: string | null; text_content: string | null };

async function resolveMails(a: { email_id?: string; subject?: string; from?: string }): Promise<Mail[]> {
  const cols = "gmail_msg_id AS id, thread_hex, client_id, subject, from_addr, sent_at::text AS sent_at, left(COALESCE(body_text,''), 3000) AS body_text, enquiry_id";
  let first: Mail | undefined;
  if (a.email_id) first = (await query<Mail>(`SELECT ${cols} FROM emails WHERE gmail_msg_id=$1`, [a.email_id]))[0];
  if (!first && a.subject) {
    const subj = a.subject.replace(/^\s*((re|fwd?|fw)\s*:\s*)+/i, "").trim().slice(0, 120);
    first = (await query<Mail>(`SELECT ${cols} FROM emails WHERE mailbox='marketing' AND subject ILIKE $1 ${a.from ? "AND (from_addr ILIKE $2 OR from_name ILIKE $2)" : ""} ORDER BY sent_at DESC LIMIT 1`, a.from ? [`%${subj}%`, `%${a.from.replace(/[<>]/g, "").slice(0, 60)}%`] : [`%${subj}%`]))[0];
  }
  if (!first && a.subject && a.from) first = (await query<Mail>(`SELECT ${cols} FROM emails WHERE mailbox='marketing' AND subject ILIKE $1 ORDER BY sent_at DESC LIMIT 1`, [`%${a.subject.replace(/^\s*((re|fwd?|fw)\s*:\s*)+/i, "").trim().slice(0, 60)}%`]))[0];
  if (!first) return [];
  if (!first.thread_hex) return [first];
  return query<Mail>(`SELECT ${cols} FROM emails WHERE mailbox='marketing' AND thread_hex=$1 ORDER BY sent_at ASC`, [first.thread_hex]);
}

/** Reads a scanned PDF or a photo with vision (needs the AI key); "" when it cannot. */
export async function ocrBuffer(buf: Buffer, filename: string): Promise<string> {
  const key = KEY(); if (!key) return "";
  const ext = filename.toLowerCase().split(".").pop() ?? "";
  const media = ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : ext === "jpg" || ext === "jpeg" ? "image/jpeg" : null;
  if (!media || buf.length > 8_000_000) return "";
  const data = buf.toString("base64");
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" }, signal: AbortSignal.timeout(90_000),
    body: JSON.stringify({ model: VISION_MODEL(), max_tokens: 3500, temperature: 0, messages: [{ role: "user", content: [
      { type: media === "application/pdf" ? "document" : "image", source: { type: "base64", media_type: media, data } },
      { type: "text", text: "Transcribe everything on this document as plain text, line by line, keeping every number, date, PO / quotation number, item description and amount exactly as printed. No commentary." },
    ] }] }),
  });
  if (!r.ok) return "";
  const j = (await r.json()) as { content?: { type: string; text?: string }[] };
  return (j.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("\n").trim();
}

async function ocr(path: string, filename: string): Promise<string> {
  if (!fs.existsSync(path)) return "";
  return ocrBuffer(fs.readFileSync(path), filename);
}

/** Text of the attachments of the mail (and of its thread). Scanned PDFs and photos are read with vision once and the text is kept. */
export async function readAttachments(a: { email_id?: string; subject?: string; from?: string; filename?: string }): Promise<{ mails: number; attachments: { file: string; from_mail: string; text: string; read_with: string }[]; note?: string }> {
  const mails = await resolveMails(a);
  if (!mails.length) return { mails: 0, attachments: [], note: "No such mail in the app." };
  const atts = await query<Att>("SELECT id, email_key, filename, saved_path, text_content FROM email_attachments WHERE email_key = ANY($1::text[]) ORDER BY id", [mails.map((m) => m.id)]);
  const out: { file: string; from_mail: string; text: string; read_with: string }[] = [];
  let ocrs = 0;
  for (const x of atts) {
    if (a.filename && !x.filename.toLowerCase().includes(a.filename.toLowerCase())) continue;
    if (/^image\d*\.(png|jpe?g|gif)$/i.test(x.filename) && !a.filename) continue; // logos and signature pictures
    let text = (x.text_content ?? "").trim(), how = "text in the file";
    if (text.length < 60 && x.saved_path && ocrs < 3) {
      const t = await ocr(x.saved_path, x.filename); ocrs++;
      if (t) { text = t; how = "vision (scanned file)"; await run("UPDATE email_attachments SET text_content=$2 WHERE id=$1", [x.id, t]); }
    }
    out.push({ file: x.filename, from_mail: mails.find((m) => m.id === x.email_key)?.subject ?? "", text: text.slice(0, 16000), read_with: how });
  }
  return { mails: mails.length, attachments: out };
}

const money = (t: string): number[] => {
  const nums = new Set<number>();
  for (const m of t.matchAll(/\b\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?\b|\b\d{4,9}(?:\.\d{1,2})?\b/g)) { const v = parseFloat(m[0].replace(/,/g, "")); if (v >= 1000 && v < 1e9) nums.add(v); }
  return [...nums].slice(0, 60);
};
const close = (a: number, b: number) => b > 0 && Math.abs(a - b) / b < 0.004;

export async function findCandidates(a: { email_id?: string; subject?: string; from?: string; client_id?: number; company?: string; text?: string; amount?: number }): Promise<unknown> {
  // it works from a mail if there is one, but also from the app alone: a company name, an amount, or text the person pasted (a WhatsApp PO, a photo read in the chat)
  const mails = a.subject || a.email_id ? await resolveMails(a) : [];
  let clientId = a.client_id ?? [...mails].reverse().find((m) => m.client_id)?.client_id ?? null;
  if (!clientId && a.company) clientId = (await query<{ id: number }>("SELECT id FROM clients WHERE NOT COALESCE(hidden,false) AND (name ILIKE $1 OR tally_name ILIKE $1) ORDER BY COALESCE(in_tally,false) DESC, id LIMIT 1", [`%${a.company.trim().slice(0, 60)}%`]))[0]?.id ?? null;
  if (!mails.length && !clientId && !a.text && !a.amount) return { error: "Nothing to go on: give the subject and sender of a mail, or a company name, or the amount / text of the document." };
  const read = mails.length ? await readAttachments(a) : { mails: 0, attachments: [] as { file: string; from_mail: string; text: string; read_with: string }[] };
  const text = `${mails.map((m) => `${m.subject ?? ""} ${m.body_text ?? ""}`).join(" ")} ${read.attachments.map((x) => x.text).join(" ")} ${a.text ?? ""} ${a.amount ?? ""}`;
  const amounts = money(text);
  const sizes = [...text.matchAll(/(\d{2,4})\s*(?:mm)?\s*[x×*]\s*(\d{3,5})/gi)].map((m) => [parseInt(m[1], 10), parseInt(m[2], 10)] as const).slice(0, 12);
  const quoteRefs = [...(text.match(/ARLLP\/[A-Za-z0-9]+\/\d{4}-\d{2}\/M\d+/gi) ?? []), ...(text.match(/\bM\s?0?\d{2,3}\b/g) ?? [])].map((x) => x.replace(/\s/g, "").toLowerCase());
  const poNos = [...new Set([...(text.match(/\bP\.?O\.?\s*(?:No\.?|number|#)?\s*[:\-]?\s*([A-Z0-9][A-Z0-9\/-]{3,})/gi) ?? [])].map((x) => x.replace(/^.*?[:\-\s]([A-Z0-9][A-Z0-9\/-]{3,})$/i, "$1")))].slice(0, 4);
  const words = new Set((text.toLowerCase().match(/[a-z]{5,}/g) ?? []).slice(0, 400));

  const enq = !clientId ? [] : await query<{ id: number; enquiry_no: string | null; enquiry_date: string | null; enquiry_type: string | null; jobwork_types: string | null; stage: string | null; status: string | null; subject: string | null; no_enq: boolean | null }>(
    "SELECT id, enquiry_no, enquiry_date::text AS enquiry_date, enquiry_type, jobwork_types, stage, status, subject, no_enquiry_on_file AS no_enq FROM enquiries WHERE client_id=$1 AND duplicate_of IS NULL ORDER BY enquiry_date DESC, id DESC LIMIT 60", [clientId]);
  const ids = enq.map((e) => e.id);
  const quotes = ids.length ? await query<{ enquiry_id: number; quote_no: string; revision: number; status: string; subtotal: number | null; gst_pct: number | null; sent_at: string | null }>(
    "SELECT enquiry_id, quote_no, revision, status, subtotal::float8 AS subtotal, gst_pct::float8 AS gst_pct, sent_at::text AS sent_at FROM quotes WHERE enquiry_id = ANY($1::int[]) AND NOT is_test", [ids]) : [];
  const rolls = ids.length ? await query<{ enquiry_id: number; roll_type: string | null; dia: number | null; fl: number | null; qty: number | null }>("SELECT enquiry_id, roll_type, dia::float8 AS dia, fl::float8 AS fl, qty FROM enquiry_rolls WHERE enquiry_id = ANY($1::int[])", [ids]) : [];
  const pos = ids.length ? await query<{ enquiry_id: number; po_no: string | null; value: number | null }>("SELECT enquiry_id, po_no, value::float8 AS value FROM purchase_orders WHERE enquiry_id = ANY($1::int[])", [ids]) : [];
  const pis = ids.length ? await query<{ enquiry_id: number; amount: number | null }>("SELECT enquiry_id, amount::float8 AS amount FROM proforma_invoices WHERE enquiry_id = ANY($1::int[])", [ids]) : [];
  const norm = (x: string | null) => (x ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  const today = Date.now();

  const cands = enq.map((e) => {
    let score = 0; const why: string[] = [];
    const qs = quotes.filter((q) => q.enquiry_id === e.id);
    for (const q of qs) {
      const ex = q.subtotal ?? 0, inc = ex * (1 + (q.gst_pct ?? 18) / 100);
      if (amounts.some((v) => close(v, ex))) { score += 60; why.push(`an amount in the PO equals quotation ${q.quote_no.split("/").pop()} (₹${Math.round(ex).toLocaleString("en-IN")} ex GST)`); }
      else if (amounts.some((v) => close(v, inc))) { score += 60; why.push(`an amount in the PO equals quotation ${q.quote_no.split("/").pop()} including GST (₹${Math.round(inc).toLocaleString("en-IN")})`); }
      const last = q.quote_no.split("/").pop()!.toLowerCase();
      if (quoteRefs.some((r) => r === last || r.endsWith(last))) { score += 100; why.push(`the PO or mail names quotation ${q.quote_no.split("/").pop()}`); }
    }
    const rs = rolls.filter((r) => r.enquiry_id === e.id);
    let sized = 0;
    for (const [d, f] of sizes) if (rs.some((r) => r.dia != null && r.fl != null && Math.abs(r.dia - d) <= 1 && Math.abs(r.fl - f) <= 1)) { sized++; if (sized <= 2) { score += 35; why.push(`roller size ${d}x${f} matches a roll of this enquiry`); } }
    const bag = `${e.subject ?? ""} ${rs.map((r) => r.roll_type ?? "").join(" ")}`.toLowerCase();
    const shared = [...new Set(bag.match(/[a-z]{5,}/g) ?? [])].filter((w) => words.has(w)).slice(0, 5);
    if (shared.length) { score += shared.length * 4; why.push(`same wording: ${shared.join(", ")}`); }
    const days = e.enquiry_date ? (today - new Date(e.enquiry_date).getTime()) / 86_400_000 : 9999;
    if (days <= 60) { score += 12; why.push("recent (within 60 days)"); } else if (days <= 180) { score += 6; why.push("within 6 months"); }
    if (!["po", "pi", "invoiced", "paid"].includes(e.stage ?? "")) { score += 8; why.push("no PO recorded on it yet"); }
    const same = pos.find((p) => e.id === p.enquiry_id && poNos.some((n) => norm(p.po_no) === norm(n)));
    if (same) { score += 40; why.push(`this very PO number (${same.po_no}) is already recorded on it`); }
    // an order the customer split into several POs: this PO together with the POs already recorded on the enquiry adds up to its proforma or quotation
    const others = pos.filter((p) => p.enquiry_id === e.id && !poNos.some((n) => norm(p.po_no) === norm(n))).reduce((t, p) => t + (p.value ?? 0), 0);
    if (others > 0) {
      let hit = "";
      for (const a2 of amounts.slice(0, 25)) for (const ex of [a2, a2 / 1.18]) {
        const tot = ex + others;
        for (const pi of pis.filter((x) => x.enquiry_id === e.id)) if (!hit && (close(tot, pi.amount ?? 0) || close(tot, (pi.amount ?? 0) / 1.18))) hit = `with the POs already recorded on it (₹${Math.round(others).toLocaleString("en-IN")}) this PO adds up to ₹${Math.round(tot).toLocaleString("en-IN")}, equal to its proforma invoice (the customer split one order into several POs)`;
        for (const q of qs) if (!hit && close(tot, q.subtotal ?? 0)) hit = `with the POs already recorded on it this PO adds up to ₹${Math.round(tot).toLocaleString("en-IN")}, equal to quotation ${q.quote_no.split("/").pop()}`;
      }
      if (hit) { score += 70; why.push(hit); }
    }
    return {
      enquiry_id: e.id, enquiry_no: e.no_enq ? "(no enquiry on file)" : e.enquiry_no, enquiry_date: e.enquiry_date, work: e.enquiry_type === "new_roll" ? "New roll" : `Jobwork${e.jobwork_types ? " · " + e.jobwork_types : ""}`, stage: e.stage, status: e.status,
      rolls: rs.slice(0, 3).map((r) => `${r.roll_type ?? "roll"} ${r.dia != null && r.fl != null ? Math.round(r.dia) + "x" + Math.round(r.fl) : ""}${r.qty && r.qty > 1 ? " (" + r.qty + ")" : ""}`),
      quotations: qs.map((q) => `${q.quote_no.split("/").pop()}${q.revision ? " R" + q.revision : ""} · ${q.sent_at ? "sent" : q.status} · ₹${Math.round(q.subtotal ?? 0).toLocaleString("en-IN")} ex GST`),
      pos_already: pos.filter((p) => p.enquiry_id === e.id).map((p) => `${p.po_no ?? "(no number)"} ₹${Math.round(p.value ?? 0).toLocaleString("en-IN")}`),
      score, why,
    };
  }).sort((x, y) => y.score - x.score).slice(0, 5);

  // the whole app, whatever the sender's company: quotations with the same amount (with or without GST) and enquiries with the same roller size, in the last year or two
  const amts = amounts.slice(0, 10);
  const dd = sizes.map(([d]) => d), ff = sizes.map(([, f]) => f);
  const elsewhere = amts.length || sizes.length ? await query<{ id: number; enquiry_no: string | null; company: string; enquiry_date: string | null; why: string }>(
    `SELECT e.id, e.enquiry_no, c.name AS company, e.enquiry_date::text AS enquiry_date,
            concat_ws('; ', CASE WHEN EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test AND EXISTS (SELECT 1 FROM unnest($1::float8[]) a WHERE abs(q.subtotal-a)/GREATEST(q.subtotal,1) < 0.004 OR abs(q.subtotal*(1+COALESCE(q.gst_pct,18)/100)-a)/GREATEST(q.subtotal,1) < 0.004)) THEN 'a quotation of this enquiry has the same amount' END,
                       CASE WHEN EXISTS (SELECT 1 FROM enquiry_rolls r WHERE r.enquiry_id=e.id AND EXISTS (SELECT 1 FROM unnest($2::float8[], $3::float8[]) s(d,f) WHERE abs(r.dia-s.d)<=1 AND abs(r.fl-s.f)<=1)) THEN 'a roll of the same size' END) AS why
     FROM enquiries e JOIN clients c ON c.id=e.client_id
     WHERE e.duplicate_of IS NULL AND e.enquiry_date >= current_date - 700 AND ($4::int IS NULL OR e.client_id <> $4)
       AND (EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test AND EXISTS (SELECT 1 FROM unnest($1::float8[]) a WHERE abs(q.subtotal-a)/GREATEST(q.subtotal,1) < 0.004 OR abs(q.subtotal*(1+COALESCE(q.gst_pct,18)/100)-a)/GREATEST(q.subtotal,1) < 0.004))
            OR EXISTS (SELECT 1 FROM enquiry_rolls r WHERE r.enquiry_id=e.id AND EXISTS (SELECT 1 FROM unnest($2::float8[], $3::float8[]) s(d,f) WHERE abs(r.dia-s.d)<=1 AND abs(r.fl-s.f)<=1)))
     ORDER BY e.enquiry_date DESC LIMIT 6`, [amts, dd, ff, clientId]) : [];
  const [t1, t2] = cands;
  const verdict = !t1 ? "no_enquiry_on_file" : t1.score >= 70 && (!t2 || t1.score - t2.score >= 25) ? "likely" : "unclear";
  return {
    company_id: clientId, verdict, found_in: mails.length ? "a mail and the app" : "the app only (no mail used)",
    read_from_the_mail: { po_numbers: poNos, amounts_found: amounts.slice(0, 12), roller_sizes: sizes.map(([d, f]) => `${d}x${f}`), quotation_refs: [...new Set(quoteRefs)].slice(0, 5), attachments_read: read.attachments.map((x) => `${x.file} (${x.read_with}, ${x.text.length} chars)`) },
    candidates: cands,
    matches_in_other_companies: elsewhere.map((x) => ({ enquiry_id: x.id, enquiry_no: x.enquiry_no, company: x.company, enquiry_date: x.enquiry_date, why: x.why })),
    how_to_answer: "If matches_in_other_companies is not empty, the PO may be from a sister / group company or a different buyer name: mention those too. Say which enquiry and quotation it most likely belongs to and WHY (the evidence above), in two or three lines. If verdict is 'unclear', list the top two and ask which. If 'no_enquiry_on_file' or every score is low, say that the enquiry was probably verbal or never recorded and that the quotation may have stayed with the manager: offer to record the PO against the best candidate only if the person confirms, or to make a new enquiry (source Verbal) for this company and then record the PO. A quotation that was never emailed or never marked sent is NOT a reason to say the PO has no home.",
  };
}
