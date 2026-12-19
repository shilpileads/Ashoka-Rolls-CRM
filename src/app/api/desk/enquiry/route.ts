import { one, query, run } from "@/lib/db";
import { financialYear, fmtQuoteNoQ, nextQuoteNumber } from "@/lib/quoteNo";
import { isBlankRoll } from "@/lib/blankRoll";
import { resolveClient } from "@/lib/quoteAI";
import { legalFromMessage } from "@/lib/legalName";
import { docHref } from "@/lib/files";

export const dynamic = "force-dynamic";

/**
 * The quotation desk saves its work here too: the enquiry becomes a real enquiry (company, rolls, drawings) and, once priced, a real quotation in the app's own tables,
 * so both show on the Dashboard tracker, Enquiries, Quotations and the company page. Calling it again with the same desk id updates the same records.
 */
let ready: Promise<unknown> | null = null;
const init = () => (ready ??= query("CREATE TABLE IF NOT EXISTS desk_links (desk_id text PRIMARY KEY, enquiry_id int, quote_id int)"));

interface Roller { nw: boolean; name: string; coating: string; dia: string; fl: string; qty: string | number; bearingNo: string; bearingCentre: string; pipeOd: string; wallIn: string; drawingNo: string; notes: string; titleTail: string }
interface Body {
  deskId: string; stage: string; mail: string;
  enq: { client: string; address: string; attn: string; sales: string; source: string; received: string; enqno: string };
  terms: { serial: string; rev: string; date: string; unit: string; payment: string; delivery: string; validity: string; phone: string };
  files: { name: string; path: string; href: string | null }[];
  lines: { i: number; qty: number; unit: number }[];
  rollers: Roller[];
}

const num = (v: unknown) => { const m = String(v ?? "").replace(/,/g, "").match(/-?\d+(?:\.\d+)?/); return m ? parseFloat(m[0]) : null; };
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const dateOf = (s: string | undefined): string => {
  const t = (s ?? "").trim();
  let m = t.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/); if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  m = t.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  return iso(new Date());
};
const fileUrl = (p: string) => "file:///" + p.split("\\").join("/");

/** What the roll is called on the quotation, in the order the sent quotations print it. */
function describe(r: Roller, qty: number): string {
  const coat = (r.coating ?? "").trim() ? (/(coating|covering)$/i.test(r.coating.trim()) ? r.coating.trim() : `${r.coating.trim()} Coating`) : "";
  const name = (r.name ?? "").trim() || "Roller";
  const l: string[] = [r.nw ? `New ${name}${coat ? ` With ${coat}` : ""}${r.titleTail ? ` ${r.titleTail}` : ""}` : `Re-coating of ${name}${coat ? ` With ${coat}` : ""}`];
  const dia = num(r.dia), fl = num(r.fl);
  if (dia && fl) l.push(`Complete to Size : Dia ${dia} X ${fl} mm FL.`);
  if (r.nw) {
    if (num(r.pipeOd)) l.push(`Shell Dia / OD : ${num(r.pipeOd)}mm`);
    if (num(r.wallIn)) l.push(`Shell Thickness : ${num(r.wallIn)}mm.`);
    if ((r.bearingNo ?? "").trim()) l.push(`Bearing No : ${r.bearingNo.trim()}`);
    if (num(r.bearingCentre)) l.push(`Bearing center : ${num(r.bearingCentre)}mm.`);
  }
  if ((r.drawingNo ?? "").trim()) l.push(`Drawing No. : ${r.drawingNo.trim()}`);
  if ((r.notes ?? "").trim() && !/^na$/i.test(r.notes.trim())) l.push(`Thickness : ${r.notes.trim()}`);
  void qty;
  return l.join("\n");
}

export async function POST(req: Request) {
  try {
    await init();
    const b = (await req.json()) as Body;
    if (!b.deskId) return Response.json({ error: "desk id missing" }, { status: 400 });
    const clientName = (b.enq?.client ?? "").replace(/^\s*m\/s\.?\s*/i, "").trim();
    const link = await one<{ enquiry_id: number | null; quote_id: number | null }>("SELECT enquiry_id, quote_id FROM desk_links WHERE desk_id=$1", [b.deskId]);
    if (!link && clientName.length < 3) return Response.json({ skipped: "no company yet" });
    // the full legal name beside the GST number in the message wins over a short "Party:" line
    const legal = legalFromMessage(b.mail ?? "", clientName);

    const rolls = (b.rollers ?? []).filter((r) => ((r.name ?? "").trim() || num(r.dia) || num(r.fl) || (r.coating ?? "").trim()) && !isBlankRoll(r.name, r.dia, r.fl, r.coating, r.bearingNo));
    const isNew = (b.rollers ?? []).some((r) => r.nw);   // the work chosen on the desk counts even when the roller has no details yet
    let enquiryId = link?.enquiry_id ?? null;
    let created = false;

    // ---- the enquiry
    if (!enquiryId) {
      const c = await resolveClient(legal?.name ?? clientName);
      // GST number, address and state from the message fill what the company does not have yet (nothing already there is changed)
      if (legal) await run("UPDATE clients SET gst_no=COALESCE(NULLIF(gst_no,''),$2), address=COALESCE(NULLIF(address,''),NULLIF($3,'')), state=COALESCE(NULLIF(state,''),NULLIF($4,'')) WHERE id=$1", [c.id, legal.gst, legal.address, legal.state]);
      if ((b.enq?.address ?? "").trim().length > 5) await run("UPDATE clients SET address=$2 WHERE id=$1 AND COALESCE(address,'')=''", [c.id, b.enq.address.trim().slice(0, 400)]);
      const fy = financialYear(), tag = `${fy.slice(2, 4)}-${fy.slice(5, 7)}`;
      const prefix = isNew ? "NR" : "JW";
      const mx = await one<{ n: number }>("SELECT COALESCE(max(substring(ref from '[0-9]+$')::int),0)::int AS n FROM enquiries WHERE ref LIKE $1", [`${prefix}-${tag}/%`]);
      const mxe = await one<{ n: number }>("SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int),0)::int AS n FROM enquiries WHERE enquiry_no LIKE $1", [`AR/ENQ/${fy}/%`]);
      const ref = `${prefix}-${tag}/${String((mx?.n ?? 0) + 1).padStart(4, "0")}`, no = `AR/ENQ/${fy}/${String((mxe?.n ?? 0) + 1).padStart(4, "0")}`;
      let mgr = (b.enq?.sales ?? "").trim() ? await one<{ id: number }>("SELECT id FROM app_users WHERE active AND (regexp_replace(lower(name), '[^a-z]', '', 'g') = $1 OR regexp_replace(lower(name), '[^a-z]', '', 'g') LIKE '%' || $1 || '%') ORDER BY id LIMIT 1", [b.enq.sales.toLowerCase().replace(/^(mr|mrs|ms)\.?\s+/i, "").replace(/[^a-z]/g, "")]) : null;
      // a sales manager typed on the desk who is not in the app yet is added (as a sales user), so the enquiry, the tracker and the quotation all carry the name
      { const typed = (b.enq?.sales ?? "").replace(/\s+/g, " ").trim();
        if (typed && !mgr && /^[A-Za-z][A-Za-z .'-]{1,40}$/.test(typed)) mgr = await one<{ id: number }>("INSERT INTO app_users (name, role, active) VALUES ($1,'sales',true) RETURNING id", [typed.replace(/\b\w/g, (c) => c.toUpperCase())]); }
      const attn = (b.enq?.attn ?? "").replace(/^(mr|mrs|ms|dr)\.?\s+/i, "").replace(/\s+ji$/i, "").trim();
      const contact = attn.length > 2 ? await one<{ id: number }>("SELECT id FROM contacts WHERE client_id=$1 AND name ILIKE $2 ORDER BY id LIMIT 1", [c.id, `%${attn}%`]) : null;
      const day = dateOf(b.enq?.received);
      const subject = ((b.mail ?? "").split("\n").map((x) => x.trim()).find((x) => x.length > 8) ?? rolls.map((r) => r.name).filter(Boolean).join(", ") ?? "Enquiry").slice(0, 140) || "Enquiry";
      const e = await one<{ id: number }>(
        `INSERT INTO enquiries (enquiry_no, ref, client_id, contact_id, enquiry_date, received_at, source, enquiry_type, subject, sales_manager_id, stage, status, client_message)
         VALUES ($1,$2,$3,$4,$5::date,$5::date,$6,$7,$8,$9,'enquiry','open',$10) RETURNING id`,
        [no, ref, c.id, contact?.id ?? null, day, (b.enq?.source ?? "").trim() || (b.mail?.trim() ? "Email" : "Verbal (told to sales manager)"), isNew ? "new_roll" : "jobwork", subject, mgr?.id ?? null, (b.mail ?? "").trim().slice(0, 6000) || null]);
      enquiryId = e!.id; created = true;
      await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Enquiry recorded from the quotation desk',$2)", [enquiryId, `${rolls.length} roll(s)${b.files?.length ? ` · ${b.files.length} drawing file(s) kept` : ""}`]);
      await run("INSERT INTO desk_links (desk_id, enquiry_id) VALUES ($1,$2) ON CONFLICT (desk_id) DO UPDATE SET enquiry_id=EXCLUDED.enquiry_id", [b.deskId, enquiryId]);
    }
    if ((b.mail ?? "").trim()) await run("UPDATE enquiries SET client_message=$2 WHERE id=$1 AND (client_message IS NULL OR client_message='')", [enquiryId, b.mail.trim().slice(0, 6000)]);
    const enq = (await one<{ ref: string | null; client_id: number }>("SELECT ref, client_id FROM enquiries WHERE id=$1", [enquiryId]))!;

    // ---- drawings and files stay with the enquiry
    const files = (b.files ?? []).filter((f) => f && f.path);
    for (const f of files) {
      const url = fileUrl(f.path);
      const has = await one("SELECT 1 FROM documents WHERE enquiry_id=$1 AND url=$2", [enquiryId, url]);
      if (!has) await run("INSERT INTO documents (enquiry_id, client_id, kind, name, url) VALUES ($1,$2,'drawing',$3,$4)", [enquiryId, enq.client_id, f.name, url]);
    }
    const drawUrl = files[0] ? fileUrl(files[0].path) : null;

    // ---- the rolls, line by line (existing lines are updated so a quotation that points at them keeps pointing)
    const have = await query<{ id: number; line_no: number }>("SELECT id, line_no FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no, id", [enquiryId]);
    const rollIds: number[] = [];
    for (let i = 0; i < rolls.length; i++) {
      const r = rolls[i];
      const vals = [(r.name ?? "").trim() || null, Math.max(1, Math.round(num(r.qty) ?? 1)), num(r.dia), num(r.fl), (r.coating ?? "").trim() || null, (r.bearingNo ?? "").trim() || null, num(r.bearingCentre), num(r.pipeOd), num(r.wallIn), (r.drawingNo ?? "").trim() || null, drawUrl];
      if (have[i]) {
        await run("UPDATE enquiry_rolls SET roll_type=$2, qty=$3, dia=$4, fl=$5, our_coating=$6, bearing_no=$7, bearing_centre=$8, shell_od=$9, shell_thk=$10, drawing_no=$11, drawing_link=COALESCE($12, drawing_link) WHERE id=$1", [have[i].id, ...vals]);
        rollIds.push(have[i].id);
      } else {
        const x = await one<{ id: number }>("INSERT INTO enquiry_rolls (enquiry_id, line_no, roll_type, qty, dia, fl, our_coating, bearing_no, bearing_centre, shell_od, shell_thk, drawing_no, drawing_link) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id", [enquiryId, i + 1, ...vals]);
        rollIds.push(x!.id);
      }
    }
    for (let i = rolls.length; i < have.length; i++) { try { await run("DELETE FROM enquiry_rolls WHERE id=$1", [have[i].id]); } catch { /* still used by a quotation line: leave it */ } }
    if (!created && !isNew !== (await one<{ t: string }>("SELECT enquiry_type AS t FROM enquiries WHERE id=$1", [enquiryId]))?.t?.startsWith("job")) { /* type is left as first recorded */ }

    // ---- the quotation, once there is something priced
    let quoteId = link?.quote_id ?? null, quoteNo: string | null = null, serial: string | null = null;
    if (b.stage === "quote" && (b.lines ?? []).length) {
      const rev = Math.max(0, parseInt(b.terms?.rev ?? "", 10) || 0);
      const base = await one<{ quote_no: string }>("SELECT quote_no FROM quotes WHERE enquiry_id=$1 AND NOT is_test ORDER BY revision, id LIMIT 1", [enquiryId]);
      let no = base?.quote_no ?? null;
      if (!no) { const fy = financialYear(); const def = (await one<{ value: string }>("SELECT value FROM settings WHERE key='quote_default_series'"))?.value?.trim() || "SSPMPL"; const prefix = `ARLLP/${def}/${fy}/M`; no = fmtQuoteNoQ(prefix, await nextQuoteNumber(new Date(), prefix)); }
      quoteNo = no; serial = no.split("/").pop() ?? null;
      const cur = await one<{ id: number; status: string; sent_at: string | null }>("SELECT id, status, sent_at::text FROM quotes WHERE enquiry_id=$1 AND quote_no=$2 AND revision=$3 AND NOT is_test ORDER BY id DESC LIMIT 1", [enquiryId, no, rev]);
      const lines = b.lines.filter((l) => rolls[l.i]).map((l) => ({ ...l, desc: describe(rolls[l.i], l.qty), roll: rollIds[l.i] ?? null }));
      const subtotal = lines.reduce((a, l) => a + l.unit * l.qty, 0);
      const t = b.terms ?? ({} as Body["terms"]);
      const units = await query<{ id: number; name: string }>("SELECT id, name FROM units ORDER BY id");
      const unitId = units.find((u) => new RegExp(/ahmedabad|kheda|gujarat/i.test(t.unit ?? "") ? "kheda|ahmedabad|gujarat" : "ghaziabad|up\\b", "i").test(u.name))?.id ?? null;
      if (cur && (cur.sent_at || cur.status === "sent")) {
        // already sent to the client: the desk never rewrites a sent quotation
        quoteId = cur.id;
      } else if (cur) {
        quoteId = cur.id;
        await run("UPDATE quotes SET subtotal=$2, quote_date=$3::date, validity=$4, delivery=$5, payment_terms=$6, unit_id=COALESCE($7, unit_id), sales_name=COALESCE(NULLIF($8,''), sales_name), sales_phone=COALESCE(NULLIF($9,''), sales_phone), attn=COALESCE(NULLIF($10,''), attn) WHERE id=$1", [quoteId, subtotal, dateOf(t.date), t.validity || null, t.delivery || null, t.payment || null, unitId, b.enq?.sales ?? "", t.phone ?? "", b.enq?.attn ?? ""]);
        await run("DELETE FROM quote_lines WHERE quote_id=$1", [quoteId]);
      } else {
        const q = await one<{ id: number }>(
          `INSERT INTO quotes (quote_no, enquiry_id, revision, quote_date, status, subtotal, gst_pct, validity, delivery, rate_terms, payment_terms, gst_terms, attn, unit_id, sales_name, sales_phone, bill_to_name, bill_to_place, internal_notes)
           VALUES ($1,$2,$3,$4::date,'draft',$5,18,$6,$7,'Ex- Our Works and Taxes, Packing & Freight Extra.',$8,'18% Extra',$9,$10,$11,$12,$13,$14,'Made on the quotation desk.') RETURNING id`,
          [no, enquiryId, rev, dateOf(t.date), subtotal, t.validity || "15 Days", t.delivery || "At earliest", t.payment || "50% advance & Balance against P.I.", (b.enq?.attn ?? "").trim() || null, unitId, b.enq?.sales || null, t.phone || null, legal?.name ?? (clientName || null), (b.enq?.address ?? "").trim() || legal?.address || null]);
        quoteId = q!.id;
        if (rev > 0) await run("UPDATE quotes SET status='superseded' WHERE enquiry_id=$1 AND quote_no=$2 AND revision<$3 AND status<>'sent'", [enquiryId, no, rev]);
        await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,$2,$3)", [enquiryId, rev ? `Revision ${rev} made on the quotation desk` : "Quotation made on the quotation desk", `${no} · ₹${Math.round(subtotal).toLocaleString("en-IN")} · not sent yet`]);
      }
      if (cur && (cur.sent_at || cur.status === "sent")) { /* lines untouched */ }
      else for (let i = 0; i < lines.length; i++) await run("INSERT INTO quote_lines (quote_id, line_no, roll_id, description, qty, unit_price) VALUES ($1,$2,$3,$4,$5,$6)", [quoteId, i + 1, lines[i].roll, lines[i].desc, lines[i].qty, lines[i].unit]);
      await run("UPDATE desk_links SET quote_id=$2 WHERE desk_id=$1", [b.deskId, quoteId]);
    }
    const quoteStatus = quoteId ? (await one<{ status: string }>("SELECT status FROM quotes WHERE id=$1", [quoteId]))?.status ?? null : null;
    return Response.json({ ok: true, enquiryId, ref: enq.ref, quoteId, quoteNo, quoteStatus, serial, created, clientId: enq.client_id });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}

/** GET ?id=ENQUIRY&desk=DESKID: an enquiry already in the app (made from a mail, the tracker or the desk) as the desk's starting state, so it is quoted in the same page. */
export async function GET(req: Request) {
  try {
    await init();
    const u = new URL(req.url), id = parseInt(u.searchParams.get("id") ?? "", 10), desk = u.searchParams.get("desk") ?? "";
    if (!Number.isFinite(id) || !desk) return Response.json({ error: "enquiry or desk id missing" }, { status: 400 });
    const e = await one<{ id: number; ref: string | null; enquiry_type: string; enquiry_date: string | null; source: string | null; subject: string | null; client: string; client_id: number; address: string | null; city: string | null; manager: string | null; contact: string | null }>(
      `SELECT e.id, e.ref, e.enquiry_type, e.enquiry_date::text, e.source, e.subject, c.name AS client, c.id AS client_id, c.address, c.city, u.name AS manager, ct.name AS contact
       FROM enquiries e JOIN clients c ON c.id=e.client_id LEFT JOIN app_users u ON u.id=e.sales_manager_id LEFT JOIN contacts ct ON ct.id=e.contact_id WHERE e.id=$1`, [id]);
    if (!e) return Response.json({ error: "enquiry not found" }, { status: 404 });
    await run("INSERT INTO desk_links (desk_id, enquiry_id) VALUES ($1,$2) ON CONFLICT (desk_id) DO UPDATE SET enquiry_id=EXCLUDED.enquiry_id", [desk, id]);
    const rolls = await query<{ roll_type: string | null; qty: number | null; dia: number | null; fl: number | null; our_coating: string | null; coating: string | null; bearing_no: string | null; bearing_centre: number | null; shell_od: number | null; shell_thk: number | null; drawing_no: string | null }>(
      "SELECT roll_type, qty, dia::float8 AS dia, fl::float8 AS fl, our_coating, coating, bearing_no, bearing_centre::float8 AS bearing_centre, shell_od::float8 AS shell_od, shell_thk::float8 AS shell_thk, drawing_no FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no, id", [id]);
    const docs = await query<{ name: string | null; url: string }>("SELECT name, url FROM documents WHERE enquiry_id=$1 AND kind IN ('drawing','enquiry') ORDER BY id LIMIT 12", [id]);
    const mail = await one<{ b: string | null }>("SELECT COALESCE(body_text, snippet) AS b FROM emails WHERE enquiry_id=$1 AND direction='in' ORDER BY sent_at LIMIT 1", [id]);
    const rem = await one<{ r: string | null }>("SELECT client_message AS r FROM enquiries WHERE id=$1", [id]);
    const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
    const files = docs.map((d) => ({ name: d.name ?? "drawing", href: docHref(d.url), path: d.url.replace(/^file:\/\/\//, "") })).filter((f) => f.href);
    const d = e.enquiry_date ? `${e.enquiry_date.slice(8, 10)}.${e.enquiry_date.slice(5, 7)}.${e.enquiry_date.slice(0, 4)}` : "";
    return Response.json({
      state: {
        enq: { client: `M/s. ${e.client}`, address: [e.address, e.city].filter(Boolean).join(", "), attn: e.contact ? `Mr. ${e.contact}` : "", sales: e.manager ?? "", source: e.source ?? "", received: d, enqno: e.ref ?? "" },
        mail: (mail?.b ?? rem?.r ?? e.subject ?? "").slice(0, 6000), files, app: { enquiryId: e.id, ref: e.ref },
        rollers: rolls.map((r) => ({ nw: e.enquiry_type === "new_roll", name: s(r.roll_type), qty: r.qty ?? 1, dia: s(r.dia), fl: s(r.fl), coating: s(r.our_coating ?? r.coating), bearingNo: s(r.bearing_no), bearingCentre: s(r.bearing_centre), pipeOd: s(r.shell_od), wallIn: s(r.shell_thk), drawingNo: s(r.drawing_no) })),
      },
    });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "failed" }, { status: 500 });
  }
}
