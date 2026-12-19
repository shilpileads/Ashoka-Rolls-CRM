import { query } from "@/lib/db";
import { shortQuoteNo } from "./enqno";

/** "Where did this come from": for each enquiry, what the app knows about how every part of it got in: the enquiry itself, its mails (which mailbox, how they were linked), quotation, PO, PI, invoices (Tally or not, which location), payments, challans. It states only what is on record, and says plainly what is not found. */

export type Trail = { from: string; lines: { what: string; how: string }[]; cols: Record<"enq" | "quote" | "challan" | "po" | "pi" | "inv" | "pay", string> };

const LINK: Record<string, string> = {
  quote_no: "our quotation number is in the mail",
  thread: "same mail thread as a certain mail",
  contact_email: "sender is a contact of the company",
  domain: "sender's e-mail domain matches the company",
  sender: "sender's e-mail matches the company",
  master_link: "linked by the master sheet",
  created: "the enquiry was created from this mail",
  "approved in Gmail": "you moved it to a Gmail label",
  "gap-fill": "linked by the app's matching rules",
  triage: "linked in the mail triage",
  rematch: "linked by the app's re-match",
  "guess removed": "link removed (was a guess)",
};
const linkWord = (m: string | null) => (!m ? "no link method recorded" : m.startsWith("evidence:") ? `re-linked on hard evidence (${m.slice(9).replace(/\+/g, ", ")})` : LINK[m] ?? m.replace(/_/g, " "));
const d = (x: unknown) => (x ? new Date(String(x)).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "");
const rs = (n: unknown) => "₹" + Math.round(Number(n ?? 0)).toLocaleString("en-IN");

export async function trailFor(ids: number[]): Promise<Map<number, Trail>> {
  const out = new Map<number, Trail>();
  if (!ids.length) return out;
  const rows = await query<{
    id: number; source: string | null; enquiry_no: string | null; created: string; noenq: boolean; first_act: string | null;
    mails: { mb: string | null; by: string | null; live: boolean; cls: string | null; dir: string | null }[] | null;
    quotes: { no: string; rev: number; own: boolean; via: string | null; at: string | null }[] | null;
    pos: { no: string | null; via: string | null; mail: boolean }[] | null;
    pis: { no: string | null; rev: number; src: string | null }[] | null;
    invs: { no: string | null; tally: boolean; unit: string | null; src: string | null; settled: boolean | null }[] | null;
    pays: { amt: number; mode: string | null; ref: string | null; on: string | null }[] | null;
    jobs: { ch: string | null; src: string | null }[] | null;
  }>(`
    SELECT e.id, e.source, e.enquiry_no, e.created_at::text AS created, e.no_enquiry_on_file AS noenq,
      (SELECT a.action || ' (' || a.at::date::text || ')' FROM activity a WHERE a.enquiry_id=e.id ORDER BY a.id LIMIT 1) AS first_act,
      (SELECT json_agg(json_build_object('mb', m.mailbox, 'by', m.matched_by, 'live', m.gmail_msg_id ~ '^[0-9a-f]{16}$', 'cls', lower(m.classification), 'dir', m.direction)) FROM emails m WHERE m.enquiry_id=e.id) AS mails,
      (SELECT json_agg(json_build_object('no', q.quote_no, 'rev', q.revision, 'own', q.own_pdf, 'via', q.sent_via, 'at', q.created_at::date::text) ORDER BY q.revision) FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test) AS quotes,
      (SELECT json_agg(json_build_object('no', p.po_no, 'via', p.received_via, 'mail', EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND lower(m.classification)='po'))) FROM purchase_orders p WHERE p.enquiry_id=e.id) AS pos,
      (SELECT json_agg(json_build_object('no', p.pi_no, 'rev', p.revision, 'src', p.source)) FROM proforma_invoices p WHERE p.enquiry_id=e.id) AS pis,
      (SELECT json_agg(json_build_object('no', i.invoice_no, 'tally', i.tally_guid IS NOT NULL, 'unit', u.name, 'src', i.source, 'settled', i.settled)) FROM invoices i LEFT JOIN units u ON u.id=i.unit_id WHERE i.enquiry_id=e.id) AS invs,
      (SELECT json_agg(json_build_object('amt', y.amount, 'mode', y.mode, 'ref', y.reference, 'on', y.paid_on::text)) FROM payments y WHERE y.enquiry_id=e.id) AS pays,
      (SELECT json_agg(json_build_object('ch', j.challan_in_no, 'src', j.source)) FROM jobcards j WHERE j.enquiry_id=e.id) AS jobs
    FROM enquiries e WHERE e.id = ANY($1::int[])`, [ids]);

  for (const r of rows) {
    const lines: Trail["lines"] = [];
    const src = r.source ?? "";
    const mails = r.mails ?? [];
    const enqMail = mails.some((m) => m.cls === "enquiry");
    // the enquiry itself
    let from: string, how: string;
    if (src === "Tally") { from = "Tally billing"; how = `made by the Tally import on ${d(r.created)} (${r.enquiry_no ?? "TLY"}) to hold the company's Tally invoices and receipts: it is not an enquiry that came in`; }
    else if (src === "Invoice (Credflow)") { from = "Credflow invoice"; how = `made on ${d(r.created)} from a Credflow invoice: it is not an enquiry that came in`; }
    else if (/^Email/.test(src)) { from = `Mail · ${src.replace(/^Email\s*-\s*/, "")}${enqMail ? "" : " (enquiry mail not found)"}`; how = `from a mail to ${src.replace(/^Email\s*-\s*/, "")}; ${r.first_act ?? "created " + d(r.created)}`; }
    else if (r.noenq) { from = "Quotation only"; how = "no enquiry was received (phone, WhatsApp, visit): it starts from the quotation"; }
    else if (/^Verbal/.test(src)) { from = "Told to the sales manager"; how = "recorded by hand; no mail"; }
    else { from = src || "not recorded"; how = r.first_act ?? `created ${d(r.created)}`; }
    lines.push({ what: "Enquiry", how });
    // mails
    if (mails.length) {
      const live = mails.filter((m) => m.live).length, tk = mails.length - live;
      const mbs = [...new Set(mails.map((m) => m.mb ?? "?"))].join(", ");
      const by = Object.entries(mails.reduce<Record<string, number>>((o, m) => { const k = linkWord(m.by); o[k] = (o[k] ?? 0) + 1; return o; }, {})).map(([k, n]) => `${n} ${k}`).join("; ");
      lines.push({ what: `Mails (${mails.length})`, how: `${mbs}${live ? `; ${live} from the live Gmail sync` : ""}${tk ? `; ${tk} from the Takeout import` : ""}. Linked: ${by}` });
    } else lines.push({ what: "Mails", how: "none linked" });
    // the money chain
    for (const q of r.quotes ?? []) lines.push({ what: `Quotation ${shortQuoteNo(q.no)}${q.rev > 0 ? " Rev " + q.rev : ""}`, how: `${q.own ? "made outside the app (own PDF)" : "made in the app"} on ${d(q.at)}${q.via ? `; sent via ${q.via.replace(/_/g, " ")}` : ""}` });
    for (const p of r.pos ?? []) lines.push({ what: `PO ${p.no ?? "(no number)"}`, how: p.via ? `received via ${p.via}` : p.mail ? "recorded from a PO mail" : "recorded by hand or imported; no PO mail linked" });
    for (const p of r.pis ?? []) lines.push({ what: `PI ${p.no ?? ""}${p.rev > 0 ? " Rev " + p.rev : ""}`, how: p.src === "excel" ? "imported from the Excel sheet" : "made in the app" });
    for (const i of r.invs ?? []) lines.push({ what: `Invoice ${i.no ?? ""}`, how: i.tally ? `Tally${i.unit ? " · " + i.unit : ""}` : i.src === "excel" ? "imported from the Excel sheet" : i.src === "app" ? "made in the app" : (i.src ?? "recorded") });
    for (const y of r.pays ?? []) lines.push({ what: `Payment ${rs(y.amt)}`, how: `${y.mode ?? "recorded"}${y.ref ? " #" + y.ref : ""}${y.on ? " · " + d(y.on) : ""}` });
    for (const j of r.jobs ?? []) lines.push({ what: `Challan ${j.ch ?? ""}`, how: j.src === "excel" ? "from the job card Excel sheet" : "recorded in the app" });
    // what is missing
    const missing = [!enqMail && !r.noenq && !/^(Tally|Invoice)/.test(src) ? "enquiry mail" : null, !(r.quotes ?? []).length ? "quotation" : null, !(r.pos ?? []).length ? "PO" : null].filter(Boolean);
    if (missing.length) lines.push({ what: "Not found", how: missing.join(", ") });
    // one line per column: where that part came from, and where it was NOT found
    const box = (cls: string[]) => [...new Set(mails.filter((m) => cls.includes(m.cls ?? "")).map((m) => (m.mb ?? "?") + "@"))].join(", ");
    const qm = box(["quotation", "revised_quotation"]), pom = box(["po"]), pim = box(["pi"]), im = box(["invoice", "invoice_issued"]), pym = box(["payment", "payment_reminder"]);
    const qs = r.quotes ?? [], pos = r.pos ?? [], pis = r.pis ?? [], invs = r.invs ?? [], pays = r.pays ?? [], jobs = r.jobs ?? [];
    const cols = {
      enq: from,
      quote: qs.length ? `${qs.some((q) => q.own) ? "made outside the app (own PDF)" : "made in the app"}${qm ? "; quotation mail in " + qm : "; no quotation mail found"}` : (qm ? `quotation mail in ${qm}, matched on client + amount + date; not recorded as a quotation yet` : "no quotation on record, none found in any email"),
      challan: jobs.length ? (jobs.some((j) => j.src === "excel") ? "job card Excel sheet" : "recorded in the app") : "no challan on record",
      po: pos.length ? (pom ? `PO mail in ${pom}` : "recorded, but no PO mail linked") : (pom ? `PO mail in ${pom}, matched on client + amount + date; not recorded as a PO yet` : "no PO on record, none found in any email"),
      pi: pis.length ? `${pis.some((p) => p.src === "excel") ? "imported from the Excel sheet" : "made in the app"}${pim ? "; PI mail in " + pim : "; no PI mail found"}` : (pim ? `PI mail in ${pim}, matched on client + amount + date; not recorded as a PI yet` : "no PI on record, none found in any email"),
      inv: invs.length ? `${invs.every((i) => i.tally) ? "Tally" : invs.some((i) => i.tally) ? "Tally and others" : "not from Tally"}${im ? "; invoice mail in " + im : "; no invoice mail found"}` : "no invoice on record",
      pay: pays.length ? `${[...new Set(pays.map((y) => y.mode ?? "recorded"))].join(", ")}${pym ? "; payment mail in " + pym : ""}` : (invs.length && invs.every((i) => i.tally && i.settled) ? "Tally shows this invoice as settled (it is not on Tally's outstanding list); the receipt entry itself is not matched to it" : invs.some((i) => i.tally && i.settled === false) ? "on Tally's outstanding list: not received yet" : "no payment on record"),
    };
    out.set(r.id, { from, lines, cols });
  }
  return out;
}
