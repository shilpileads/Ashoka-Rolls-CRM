import Link from "@/components/NoPrefetchLink";
import { readPoRows } from "@/lib/orderDetail";
import { notFound } from "next/navigation";
import { one, query } from "@/lib/db";
import PiDoc from "@/components/PiDoc";
import { stateFromText } from "@/lib/stateFill";
import { advanceFromTerms } from "@/lib/amount";
import PiActions from "@/components/PiActions";
import { piBarData } from "@/lib/piBar";
import { billNames } from "@/lib/names";
import { financialYear, fmtQuoteNo, nextQuoteNumber, noBase, transactionNo } from "@/lib/quoteNo";
import { DEFAULT_BANK, DEFAULT_NOTE, type PiDocState } from "@/lib/piDoc";

export const dynamic = "force-dynamic";

const today = () => new Date().toISOString().slice(0, 10);
const txt = (v: unknown) => (v == null ? "" : String(v));

/**
 * The PI as a document, in three ways:
 *   - new:      /pi/new?enquiry=ID               lines copied from the latest quotation, number from the quotation
 *                                                &from=POID takes that PO's lines, &rows= the rows just typed or read from a drawing
 *   - revise:   /pi/new?enquiry=ID&revise=PIID   everything copied from that PI; same number, revision + 1
 *   - edit:     /pi/new?enquiry=ID&edit=PIID     change that PI in place
 */
export default async function NewPi({ searchParams }: { searchParams: Promise<{ enquiry?: string; err?: string; revise?: string; edit?: string; from?: string; po?: string; pod?: string; rows?: string; challan?: string; ours?: string; basis?: string }> }) {
  const sp = await searchParams; const eid = parseInt(sp.enquiry ?? "", 10);
  const e = Number.isFinite(eid) ? await one<{ id: number; client_id: number; client: string; addr: string | null; attn: string | null }>(
    `SELECT e.id, e.client_id, c.name AS client, NULLIF(concat_ws(', ', NULLIF(c.address,''), NULLIF(c.city,''), NULLIF(c.state,'')), '') AS addr,
            (SELECT name FROM contacts WHERE client_id=c.id ORDER BY is_primary DESC, id LIMIT 1) AS attn FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1`, [eid]) : undefined;
  if (!e) notFound();
  const units = await query<{ id: number; name: string; gst_no: string | null; address: string | null }>("SELECT id, name, gst_no, address FROM units ORDER BY id");
  const names = await billNames(e.client_id);
  // whose state decides the tax: the GST number on the PO, else on the company, else the state or address we hold
  const who = await one<{ gst: string | null; state: string | null; po_gst: string | null; po_addr: string | null }>(
    `SELECT c.gst_no AS gst, c.state, o.gst_no AS po_gst, o.bill_address AS po_addr FROM clients c
     LEFT JOIN LATERAL (SELECT gst_no, bill_address FROM purchase_orders WHERE enquiry_id=$2 ORDER BY id DESC LIMIT 1) o ON true WHERE c.id=$1`, [e.client_id, eid]);
  const clientState = (stateFromText(who?.po_gst?.toUpperCase() ?? "", { alias: false, names: false }) ?? stateFromText(who?.gst?.toUpperCase() ?? "", { alias: false, names: false })
    ?? stateFromText(who?.state ?? "") ?? stateFromText(e.addr ?? "") ?? stateFromText(who?.po_addr ?? ""))?.state ?? null;
  const unitStates = Object.fromEntries(units.map((u) => [u.id, stateFromText(u.gst_no ?? "", { alias: false, names: false })?.state ?? stateFromText(u.address ?? "")?.state ?? null]));
  const taxFor = (unitId: number | null) => (clientState && unitId && unitStates[unitId] ? (unitStates[unitId] === clientState ? ("CGST+SGST" as const) : ("IGST" as const)) : null);
  const srcId = parseInt(sp.edit ?? sp.revise ?? "", 10);
  const src = Number.isFinite(srcId) ? await one<Record<string, any>>("SELECT *, pi_date::text AS d, po_date::text AS pod, sent_on::text AS so FROM proforma_invoices WHERE id=$1 AND enquiry_id=$2", [srcId, eid]) : undefined;
  const isEdit = !!sp.edit && !!src, isRevise = !!sp.revise && !!src;

  let initial: PiDocState;
  let note = ""; // where the rows and prices of a new PI came from
  if (src) {
    let saved: PiDocState | null = null;
    try { saved = src.doc_json ? (JSON.parse(src.doc_json) as PiDocState) : null; } catch { saved = null; }
    if (saved) initial = { ...saved, date: isRevise ? today() : saved.date, revisionNote: "" };
    else {
      const ls = await query<{ description: string; qty: number; rate: number; per: string }>("SELECT description, qty::float8 AS qty, rate::float8 AS rate, per FROM pi_lines WHERE pi_id=$1 ORDER BY line_no", [src.id]);
      // an uploaded PI: what its paper says (name and address as printed, challan, tax, bank, note) is copied, not rebuilt from the company record
      let det: Record<string, any> | null = null;
      try { det = src.details_json ? (typeof src.details_json === "string" ? JSON.parse(src.details_json) : src.details_json) : null; } catch { det = null; }
      const printedName = txt(det?.company).replace(/^\s*m\/s\.?\s*/i, "").trim();
      const challan = txt((Array.isArray(det?.extra) ? det!.extra.find((x: any) => /challan/i.test(txt(x?.label))) : null)?.value) || txt(det?.reference) || "NA";
      const taxType = txt(det?.taxType).toUpperCase();
      const bankPrinted = det?.bankName && det?.bankAccount ? [`BANK NAME : ${det.bankName}`, ...(det.bankBranch ? [`ADDRESS : ${det.bankBranch}`] : []), `ACCOUNT NO : ${det.bankAccount}`, ...(det.bankIfsc ? [`IFSC CODE : ${det.bankIfsc}`] : [])].join("\n") : "";
      initial = {
        client: txt(src.bill_to_name) || printedName || e.client, address: txt(det?.address) || (e.addr ?? ""), attn: txt(src.attn) || txt(det?.attn) || (e.attn ?? ""), piNo: txt(src.pi_no), date: isRevise ? today() : (src.d ?? today()), challan, tax: taxType === "CGST+SGST" ? "CGST+SGST" : "IGST",
        poRef: txt(src.po_ref), poDate: txt(src.pod), unitId: src.unit_id ?? (units.find((u) => /ghaziabad|unit.?2/i.test(u.name + " " + (u.address ?? "")))?.id ?? units[0]?.id ?? 1), currency: txt(src.currency) || "INR", gstPct: String(src.gst_pct ?? 18), advanceDue: src.advance_due ? String(src.advance_due) : "",
        bank: bankPrinted || DEFAULT_BANK, note: txt(det?.remarks) || DEFAULT_NOTE, terms: txt(src.terms), blocks: [], revisionNote: "",
        lines: ls.map((l, i) => ({ key: i + 1, kind: "item" as const, desc: l.description, qty: String(l.qty), rate: String(l.rate), per: l.per || "Each" })),
      };
    }
  } else {
    const [po, quote] = await Promise.all([
      one<{ po_no: string | null; po_date: string | null }>("SELECT po_no, po_date::text FROM purchase_orders WHERE enquiry_id=$1 ORDER BY id DESC LIMIT 1", [eid]),
      one<{ id: number; quote_no: string; gst_pct: number; payment_terms: string | null; delivery: string | null }>("SELECT id, quote_no, gst_pct::float8, payment_terms, delivery FROM quotes WHERE enquiry_id=$1 AND NOT is_test ORDER BY revision DESC, id DESC LIMIT 1", [eid]),
    ]);
    const ql = quote ? await query<{ description: string; qty: number; unit_price: number }>("SELECT description, qty::float8 AS qty, unit_price::float8 AS unit_price FROM quote_lines WHERE quote_id=$1 AND (qty > 0 OR unit_price > 0) ORDER BY line_no", [quote.id]) : [];
    const qpref = `ARLLP/SSPMPL/${financialYear()}/M`;
    const tx = quote ? null : await transactionNo(eid);
    // made from an uploaded PO: its rows. Made from a drawing, or nothing quoted yet: the roller rows of the enquiry. A price is only what was quoted, ordered or typed.
    const fromPo = /^\d+$/.test(sp.from ?? "") ? await query<{ description: string; qty: number; unit_price: number }>(
      `SELECT COALESCE(NULLIF(l.description,''), concat_ws(' ', l.roller, l.work)) AS description, COALESCE(l.qty,1)::float8 AS qty, COALESCE(l.rate,0)::float8 AS unit_price
       FROM po_lines l JOIN purchase_orders o ON o.id=l.po_id WHERE o.id=$1 AND o.enquiry_id=$2 ORDER BY l.line_no`, [parseInt(sp.from!, 10), eid]) : [];
    // [description, qty, rate] as they stood on the Make a PI screen (used when there is no PO)
    let typed: { description: string; qty: number; unit_price: number }[] = [];
    try { const r = JSON.parse(sp.rows ?? "[]"); if (Array.isArray(r)) typed = r.slice(0, 20).map((x) => ({ description: String(x?.[0] ?? "").slice(0, 400), qty: Number(x?.[1]) || 1, unit_price: Number(x?.[2]) || 0 })).filter((x) => x.description); } catch { typed = []; }
    // nothing quoted and nothing typed: the rows of the latest PO on this enquiry
    const lastPo = await one<{ id: number; po_no: string | null; value: number | null; payment_terms: string | null; delivery_terms: string | null; bill_address: string | null; contact: string | null }>("SELECT id, po_no, value::float8 AS value, payment_terms, delivery_terms, bill_address, contact FROM purchase_orders WHERE enquiry_id=$1 ORDER BY id DESC LIMIT 1", [eid]);
    // once the client has sent an order, the PI follows the order, not the quotation (unless the quotation was chosen on the Make a PI screen)
    let poRows: { description: string; qty: number; unit_price: number }[] = [];
    if (!fromPo.length && !typed.length && lastPo && sp.basis !== "quote") {
      poRows = await query<{ description: string; qty: number; unit_price: number }>(
        `SELECT COALESCE(NULLIF(description,''), concat_ws(' ', roller, work)) AS description, COALESCE(qty,1)::float8 AS qty, COALESCE(rate,0)::float8 AS unit_price FROM po_lines WHERE po_id=$1 ORDER BY line_no`, [lastPo.id]);
      // the lines were not recorded with the PO: read them from the PO file, and take them only if they add up to the order value
      if (!poRows.length) {
        const read = await readPoRows(lastPo.id).catch(() => []);
        const sum = read.reduce((a, r) => a + r.qty * r.rate, 0), v = lastPo.value ?? 0;
        if (sum > 0 && (!v || Math.abs(sum - v) / v < 0.01 || Math.abs(sum * 1.18 - v) / v < 0.01)) poRows = read.map((r) => ({ description: r.description, qty: r.qty, unit_price: r.rate }));
      }
    }
    const fromRows = !fromPo.length && !typed.length && !ql.length && !poRows.length ? await query<{ description: string; qty: number; unit_price: number }>(
      `SELECT concat_ws(' ', roll_type, CASE WHEN dia IS NOT NULL AND fl IS NOT NULL THEN 'Size ' || dia::float8 || ' X ' || fl::float8 || 'mm' END, other_spec) AS description,
              COALESCE(qty,1)::float8 AS qty, COALESCE(price_each,0)::float8 AS unit_price FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no`, [eid]) : [];
    const rows = fromPo.length ? fromPo : typed.length ? typed : poRows.length ? poRows : ql.length ? ql : fromRows;
    const byPo = !typed.length && (fromPo.length > 0 || poRows.length > 0);
    if (byPo) note = `Rows and prices are from PO ${lastPo?.po_no ?? ""}, not the quotation.`;
    else if (!typed.length && lastPo && ql.length && sp.basis !== "quote") note = `The lines of PO ${lastPo.po_no ?? ""} could not be read, so these rows are from the quotation. Check every rate against the PO.`;
    const suggested = quote ? `${noBase(quote.quote_no)}-PI` : tx ? `${fmtQuoteNo(tx.prefix, tx.n)}-PI` : `${fmtQuoteNo(qpref, await nextQuoteNumber(new Date(), qpref))}-PI`;
    initial = {
      client: names[0] ?? e.client, address: e.addr || (lastPo?.bill_address ?? ""), attn: e.attn || (lastPo?.contact ?? ""), piNo: suggested, date: today(), challan: "NA", tax: "IGST", poRef: sp.po?.slice(0, 60) || (po?.po_no ?? ""), poDate: sp.pod && /^\d{4}-\d{2}-\d{2}$/.test(sp.pod) ? sp.pod : (po?.po_date ?? ""), unitId: units[0]?.id ?? 1,
      currency: "INR", gstPct: String(quote?.gst_pct ?? 18), advanceDue: "", bank: DEFAULT_BANK, note: DEFAULT_NOTE, terms: (byPo && (lastPo?.payment_terms || lastPo?.delivery_terms) ? [lastPo.payment_terms || quote?.payment_terms, quote?.delivery || lastPo.delivery_terms] : [quote?.payment_terms, quote?.delivery]).filter(Boolean).join(" · "), blocks: [], revisionNote: "",
      lines: rows.length ? rows.map((l, i) => ({ key: i + 1, kind: "item" as const, desc: l.description, qty: String(l.qty), rate: l.unit_price ? String(l.unit_price) : "", per: "Each" })) : [{ key: 1, kind: "item" as const, desc: "", qty: "1", rate: "", per: "Each" }],
    };
  }
  // money already recorded on this PI (here or on its page) shows on the form
  if (src && Number(src.advance_received) > 0) initial = { ...initial, advanceReceived: String(src.advance_received), receivedBy: txt(src.advance_by), receivedRef: txt(src.advance_ref), receivedOn: src.advance_date ? String(src.advance_date instanceof Date ? src.advance_date.toISOString() : src.advance_date).slice(0, 10) : "" };
  // the challan the rollers came in on: the one just uploaded, else the one on the order
  if (!src) {
    const ch = sp.challan?.trim() || (await one<{ t: string | null }>(
      `SELECT concat_ws(' dt. ', no, to_char(d,'DD.MM.YYYY')) AS t FROM (
         SELECT challan_in_no AS no, challan_in_date AS d FROM jobcards WHERE enquiry_id=$1 AND NULLIF(challan_in_no,'') IS NOT NULL
         UNION ALL SELECT challan_in_no, challan_in_date FROM purchase_orders WHERE enquiry_id=$1 AND NULLIF(challan_in_no,'') IS NOT NULL) x ORDER BY d DESC NULLS LAST LIMIT 1`, [eid]))?.t;
    if (ch) initial = { ...initial, challan: ch.slice(0, 80) };
  }
  // money already recorded against this order, and not shown on another PI, comes in by itself; else an advance named in the terms is asked
  if ((!src || isRevise) && !(Number(initial.advanceReceived) > 0)) {
    const m = await one<{ v: number; d: string | null; terms: string | null; how: string | null; ref: string | null }>(
      `SELECT CASE WHEN EXISTS (SELECT 1 FROM invoices WHERE enquiry_id=$1) THEN 0
          ELSE COALESCE((SELECT sum(amount) FROM payments WHERE enquiry_id=$1),0) - COALESCE((SELECT sum(advance_received) FROM proforma_invoices WHERE enquiry_id=$1),0) END::float8 AS v,
        (SELECT max(paid_on)::text FROM payments WHERE enquiry_id=$1) AS d,
        (SELECT COALESCE(pay_by, NULLIF(mode,'Advance')) FROM payments WHERE enquiry_id=$1 ORDER BY paid_on DESC NULLS LAST, id DESC LIMIT 1) AS how,
        (SELECT COALESCE(ref_no, CASE WHEN reference ILIKE 'Advance against%' THEN NULL ELSE reference END) FROM payments WHERE enquiry_id=$1 ORDER BY paid_on DESC NULLS LAST, id DESC LIMIT 1) AS ref,
        (SELECT payment_terms FROM purchase_orders WHERE enquiry_id=$1 ORDER BY id DESC LIMIT 1) AS terms`, [eid]);
    if (m && m.v > 0.5) initial = { ...initial, advanceReceived: String(m.v), receivedOn: m.d ?? "", receivedBy: m.how ?? "", receivedRef: m.ref ?? "" };
    else if (!initial.advanceDue) {
      const pct = advanceFromTerms(initial.terms) ?? advanceFromTerms(m?.terms ?? "");
      if (pct) initial = { ...initial, advanceDue: `${pct}%` };
    }
  }
  // billed from the works the rollers were sent to
  if (!src && sp.ours) { const u = units.find((x) => x.gst_no?.startsWith(sp.ours!)); if (u) initial = { ...initial, unitId: u.id }; }
  // else from the unit the challan or the order names
  else if (!src) {
    const at = (await one<{ u: string | null }>(`SELECT unit AS u FROM (SELECT unit, 1 AS o, id FROM jobcards WHERE enquiry_id=$1 AND unit IS NOT NULL UNION ALL SELECT unit, 2, id FROM purchase_orders WHERE enquiry_id=$1 AND unit IS NOT NULL) x ORDER BY o, id DESC LIMIT 1`, [eid]))?.u ?? "";
    const u = at ? units.find((x) => (/ghaziabad|unit.?2/i.test(at) ? /ghaziabad/i : /ahmedabad|kheda|unit.?1/i).test(x.name + " " + (x.address ?? ""))) : undefined;
    if (u) initial = { ...initial, unitId: u.id };
  }
  // a new PI takes the tax from the two states; a saved one keeps what it was saved with
  if (!src) initial = { ...initial, tax: taxFor(initial.unitId) ?? initial.tax };
  const bar = isEdit && src ? await piBarData(src.id) : null;
  const title = isRevise ? `Revise proforma invoice ${txt(src?.pi_no)}` : isEdit ? `Edit proforma invoice ${txt(src?.pi_no)}` : "New proforma invoice";
  return (
    <>
      <div className="mb-2 text-[12px]"><Link href={`/enquiries/${eid}`} className="text-stone-600 hover:text-red-700">← {e.client}</Link></div>
      {bar ? <PiActions d={bar} back={`/pi/new?enquiry=${eid}&edit=${src!.id}`} /> : null}
      {isRevise ? <div className="mb-3 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[13px] text-sky-950">This is an exact copy of the PI. Change what you need, then press <b>Save</b>. It is saved as the next revision of the same PI number; then <b>Download PDF</b>, <b>Send to sales manager</b>, <b>Send to MD</b>, <b>MD approved</b> and <b>Draft email to client</b> appear on the next page.</div> : null}
      {note ? <div className={`mb-3 rounded-lg border px-3 py-2 text-[13px] ${note.startsWith("Rows") ? "border-emerald-200 bg-emerald-50 text-emerald-950" : "border-amber-300 bg-amber-50 text-amber-950"}`}>{note}</div> : null}
      <PiDoc initial={initial} enquiryId={eid} editId={isEdit ? src!.id : null} reviseOf={isRevise ? src!.id : null} units={units} clientState={clientState} unitStates={unitStates} title={title} err={sp.err} sentWarn={isEdit && !!src?.so} />
    </>
  );
}
