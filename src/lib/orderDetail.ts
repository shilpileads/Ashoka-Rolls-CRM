// What an order holds, for the "This PI is for" box: its PO, quotation, challan and enquiry, each with the figures on it.
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { one, query } from "./db";
import { docHref } from "./files";
import { journeyFor } from "./journey2";
import { readForPi } from "./piRead";
import type { OrderDetail, OrderRow } from "./piTypes";

const short = (no: string) => no.replace(/^ARLLP\/[^/]+\/\d{4}-\d{2}\//, "").replace(/\s*\(outside app.*$/i, "");

const typeOf = (url: string): "pdf" | "image" | "link" => (/\.pdf$/i.test(url) ? "pdf" : /\.(png|jpe?g|webp|gif)$/i.test(url) ? "image" : "link");
/** The papers of one order: PO, quotation, PI, challan, drawings and what came with the enquiry. Each file once. */
async function papers(id: number): Promise<OrderDetail["docs"]> {
  const [pos, qs, pis, jcs, files, e] = await Promise.all([
    query<{ no: string | null; url: string | null }>("SELECT po_no AS no, pdf_url AS url FROM purchase_orders WHERE enquiry_id=$1 ORDER BY id DESC", [id]),
    query<{ id: number; no: string; revision: number }>("SELECT id, quote_no AS no, revision FROM quotes WHERE enquiry_id=$1 AND NOT is_test ORDER BY revision DESC, id DESC LIMIT 4", [id]),
    query<{ id: number; no: string | null; revision: number }>("SELECT id, pi_no AS no, revision FROM proforma_invoices WHERE enquiry_id=$1 ORDER BY id DESC LIMIT 4", [id]),
    query<{ no: string | null; url: string | null }>("SELECT challan_in_no AS no, file_url AS url FROM jobcards WHERE enquiry_id=$1 ORDER BY id DESC", [id]),
    query<{ kind: string; name: string | null; url: string }>("SELECT kind, name, url FROM documents WHERE enquiry_id=$1 ORDER BY id DESC LIMIT 30", [id]),
    one<{ mail: string | null }>("SELECT email_link AS mail FROM enquiries WHERE id=$1", [id]),
  ]);
  const out: OrderDetail["docs"] = [], seen = new Set<string>();
  const add = (group: OrderDetail["docs"][number]["group"], label: string, url: string | null, type?: "pdf" | "image" | "link") => {
    const href = docHref(url);
    if (!href) return;
    // the same paper saved twice is shown once: kept files are told apart by their name, without the code put in front of it
    const key = href.startsWith("/api/file") ? decodeURIComponent(href).split(/[\\/]/).pop()!.replace(/^(?:[0-9a-f]{8}|m[0-9a-z]{7})_/, "").toLowerCase() : href;
    if (seen.has(key)) return;
    seen.add(key); out.push({ group, label, href, type: type ?? typeOf(url!) });
  };
  for (const p of pos) add("po", `PO ${p.no ?? ""}`.trim(), p.url);
  for (const q of qs) add("quote", `Quotation ${short(q.no)}${q.revision > 0 ? ` Rev ${q.revision}` : ""}`, `/quotes/${q.id}/pdf`, "pdf");
  for (const p of pis) add("pi", `PI ${short(p.no ?? "")}${p.revision > 0 ? ` Rev ${p.revision}` : ""}`, `/api/doc/pi/${p.id}`, "pdf");
  for (const j of jcs) add("challan", `Challan ${j.no ?? ""}`.trim(), j.url);
  const group: Record<string, OrderDetail["docs"][number]["group"]> = { po: "po", quote: "quote", pi: "pi", challan: "challan", drawing: "drawing", enquiry: "enquiry" };
  const title: Record<string, string> = { po: "PO", quote: "Quotation", pi: "PI", challan: "Challan", drawing: "Drawing", enquiry: "Enquiry", other: "Paper", invoice: "Invoice" };
  for (const f of files) add(group[f.kind] ?? "other", `${title[f.kind] ?? "Paper"}: ${(f.name ?? "file").slice(0, 40)}`, f.url);
  if (e?.mail) add("enquiry", "Enquiry mail", e.mail, "link");
  return out;
}

export async function orderDetails(ids: number[], poNo = ""): Promise<Record<number, OrderDetail>> {
  const out: Record<number, OrderDetail> = {};
  const journeys = await journeyFor(ids);
  for (const id of ids) {
    const e = await one<{ d: string; type: string; jw: string | null; subject: string | null; source: string | null; manager: string | null }>(
      `SELECT e.enquiry_date::text AS d, e.enquiry_type AS type, e.jobwork_types AS jw, e.subject, e.source, u.name AS manager
       FROM enquiries e LEFT JOIN app_users u ON u.id=e.sales_manager_id WHERE e.id=$1`, [id]);
    if (!e) continue;
    const rolls = await query<{ t: string }>(
      `SELECT concat_ws(' ', roll_type, CASE WHEN dia IS NOT NULL AND fl IS NOT NULL THEN dia::float8 || ' x ' || fl::float8 || ' mm' END, CASE WHEN qty > 1 THEN '(' || qty || ' nos)' END) AS t
       FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no LIMIT 6`, [id]);
    // the PO with the number on the paper, else the latest
    const po = await one<{ id: number; no: string | null; d: string | null; value: number | null; terms: string | null; url: string | null; cno: string | null; cd: string | null; dl: string | null }>(
      `SELECT id, po_no AS no, po_date::text AS d, value::float8 AS value, payment_terms AS terms, pdf_url AS url, challan_in_no AS cno, challan_in_date::text AS cd, delivery_terms AS dl
       FROM purchase_orders WHERE enquiry_id=$1 ORDER BY (lower(trim(COALESCE(po_no,'')))=lower(trim($2))) DESC, po_date DESC NULLS LAST, id DESC LIMIT 1`, [id, poNo]);
    const poLines = po ? await query<OrderRow>(
      "SELECT COALESCE(NULLIF(description,''), concat_ws(' ', roller, work)) AS description, COALESCE(qty,1)::float8 AS qty, COALESCE(rate,0)::float8 AS rate FROM po_lines WHERE po_id=$1 ORDER BY line_no", [po.id]) : [];
    const q = await one<{ id: number; no: string; revision: number; d: string | null; sent: boolean; subtotal: number | null; gst: number | null; pay: string | null; dl: string | null }>(
      `SELECT id, quote_no AS no, revision, quote_date::text AS d, (sent_at IS NOT NULL OR status='sent') AS sent, subtotal::float8 AS subtotal, gst_pct::float8 AS gst, payment_terms AS pay, delivery AS dl
       FROM quotes WHERE enquiry_id=$1 AND NOT is_test AND status<>'superseded' ORDER BY revision DESC, id DESC LIMIT 1`, [id]);
    const qLines = q ? await query<OrderRow>("SELECT description, qty::float8 AS qty, unit_price::float8 AS rate FROM quote_lines WHERE quote_id=$1 AND (qty > 0 OR unit_price > 0) ORDER BY line_no", [q.id]) : [];
    const sub = q?.subtotal ?? qLines.reduce((a, l) => a + l.qty * l.rate, 0);
    const jc = await one<{ no: string | null; d: string | null }>("SELECT challan_in_no AS no, challan_in_date::text AS d FROM jobcards WHERE enquiry_id=$1 AND challan_in_no IS NOT NULL ORDER BY challan_in_date DESC NULLS LAST, id DESC LIMIT 1", [id]);
    const rrows = await query<OrderRow & { dia: number | null; fl: number | null }>(
      `SELECT concat_ws(' ', roll_type, other_spec) AS description, COALESCE(qty,1)::float8 AS qty, COALESCE(price_each,0)::float8 AS rate, dia::float8 AS dia, fl::float8 AS fl FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no LIMIT 12`, [id]);
    const pis = await query<{ no: string | null }>("SELECT pi_no AS no FROM proforma_invoices WHERE enquiry_id=$1 ORDER BY id DESC LIMIT 4", [id]);
    const pl = await one<{ id: number; no: string | null; d: string | null; amount: number | null; terms: string | null }>("SELECT id, pi_no AS no, pi_date::text AS d, amount::float8 AS amount, terms FROM proforma_invoices WHERE enquiry_id=$1 ORDER BY pi_date DESC NULLS LAST, revision DESC, id DESC LIMIT 1", [id]);
    const plRows = pl ? await query<OrderRow>("SELECT description, qty::float8 AS qty, rate::float8 AS rate FROM pi_lines WHERE pi_id=$1 ORDER BY line_no", [pl.id]) : [];
    out[id] = {
      po: po ? { id: po.id, no: po.no ?? "", date: po.d ?? "", value: po.value, terms: po.terms ?? "", delivery: po.dl ?? "", file: !!po.url, lines: poLines } : null,
      quote: q ? { no: `${/^MAIL\//i.test(q.no) ? "sent by mail" : short(q.no)}${q.revision > 0 ? ` Rev ${q.revision}` : ""}`, date: q.d ?? "", sent: q.sent, subtotal: sub, total: sub * (1 + (q.gst ?? 18) / 100), payment: q.pay ?? "", delivery: q.dl ?? "", lines: qLines } : null,
      challan: jc?.no ? { no: jc.no, date: jc.d ?? "" } : po?.cno ? { no: po.cno, date: po.cd ?? "" } : null,
      enquiry: { date: e.d, work: e.type === "new_roll" ? "New roll" : e.jw || "Job work", manager: e.manager ?? "", source: e.source ?? "", subject: e.subject ?? "", rollers: rolls.map((r) => r.t).filter(Boolean), rows: rrows },
      pi: pis.map((p) => short(p.no ?? "")).filter(Boolean),
      piDoc: pl ? { no: short(pl.no ?? ""), date: pl.d ?? "", total: pl.amount ?? 0, terms: pl.terms ?? "", lines: plRows } : null,
      docs: await papers(id),
      journey: journeys.get(id) ?? [],
      message: (await one<{ m: string | null }>("SELECT client_message AS m FROM enquiries WHERE id=$1", [id]))?.m?.slice(0, 1500) ?? "",
    };
    // the challan has its own place in the journey, after the order
    const d = out[id], at = d.journey.findIndex((s) => s.key === "po");
    if (at >= 0 && !d.journey.some((s) => s.label === "Challan"))
      d.journey = [...d.journey.slice(0, at + 1), { key: "challan", label: "Challan", state: d.challan ? "app" : "none", date: d.challan?.date || null }, ...d.journey.slice(at + 1)];
  }
  return out;
}

/** The rows of a PO whose lines were never typed in: read from its kept file. Nothing is saved; a rate is only what is printed. */
const poCache = new Map<string, OrderRow[]>();
export async function readPoRows(poId: number): Promise<OrderRow[]> {
  const po = await one<{ url: string | null }>("SELECT pdf_url AS url FROM purchase_orders WHERE id=$1", [poId]);
  if (!po?.url || /^https?:/i.test(po.url)) return [];
  const file = po.url.startsWith("file:") ? fileURLToPath(po.url) : po.url;
  if (!fs.existsSync(file)) return [];
  const key = file + ":" + fs.statSync(file).mtimeMs, had = poCache.get(key);
  if (had) return had;
  const r = await readForPi([{ name: file.replace(/^.*[\\/]/, ""), buf: fs.readFileSync(file) }]);
  const rows = r.lines.map((l) => ({ description: l.description || l.roller, qty: +l.qty || 1, rate: +l.rate || 0 }));
  if (rows.some((x) => x.rate > 0)) poCache.set(key, rows);
  return rows;
}
