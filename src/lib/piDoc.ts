// A PI as a document: every field on it can be typed over, lines and text can be added anywhere, and the whole thing is kept as it was laid out
// (so it can be reopened, revised, printed as a PDF, or changed by chat). The numbers (lines, total, GST, advance) are also kept in the usual PI tables.
import { one, run } from "./db";
import { clearCache } from "./cache";
import { BANK } from "./docs";
import { amountOf } from "./amount";

export interface PiLineDoc { key: number; kind: "item" | "text"; desc: string; qty: string; rate: string; per: string }
export interface PiBlock { id: number; at: "top" | "table" | "bank" | "end"; text: string }
export interface PiDocState {
  client: string; address: string; attn: string; piNo: string; date: string; challan: string; poRef: string; poDate: string;
  unitId: number | null; currency: string; gstPct: string; advanceDue: string; advanceReceived?: string; receivedOn?: string; receivedBy?: string; receivedRef?: string; bank: string; note: string; terms: string;
  lines: PiLineDoc[]; blocks: PiBlock[]; revisionNote: string;
  /** IGST (supply to another state, the usual case) or CGST + SGST (same state) */
  tax?: "IGST" | "CGST+SGST";
}

export const DEFAULT_BANK = [`BANK NAME : ${BANK.name}`, `ADDRESS : ${BANK.address}`, `ACCOUNT NO : ${BANK.account}`, `IFSC CODE : ${BANK.ifsc}`].join("\n");
export const DEFAULT_NOTE = "Kindly arrange to make full Payment at mentioned Bank and acknowledge the same.";

const num = (v: string | number | null | undefined) => { const x = parseFloat(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : 0; };
export function piTotals(d: Pick<PiDocState, "lines" | "gstPct" | "currency" | "advanceDue">) {
  const basic = d.lines.filter((l) => l.kind === "item").reduce((a, l) => a + num(l.qty) * num(l.rate), 0);
  const exp = d.currency !== "INR";
  const gst = exp ? 0 : basic * num(d.gstPct) / 100;
  const grand = basic + gst;
  const adv = num(d.advanceDue);
  return { basic, gst, grand, adv: adv > 0 ? adv : 0, balance: adv > 0 ? grand - adv : 0, exp };
}

/** Saves the document. `editId`: change that PI in place. `reviseOf`: a new revision of that PI (same number, revision + 1). Otherwise a new PI. Returns the PI's id. */
export async function savePiDoc(a: { doc: PiDocState; enquiryId: number; editId?: number | null; reviseOf?: number | null }): Promise<{ id: number; error?: string }> {
  // "30%" typed in an advance box is saved as the rupees it comes to
  const whole = piTotals(a.doc).grand, rupees = (v: string | undefined) => (String(v ?? "").includes("%") ? String(amountOf(v, whole)) : v ?? "");
  const d: PiDocState = { ...a.doc, advanceDue: rupees(a.doc.advanceDue), advanceReceived: rupees(a.doc.advanceReceived) };
  const items = d.lines.filter((l) => l.kind === "item" && l.desc.trim());
  if (!items.length) return { id: 0, error: "Add at least one line with a description." };
  if (!d.piNo.trim()) return { id: 0, error: "Type the PI number." };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) return { id: 0, error: "Pick the PI date." };
  const t = piTotals(d);
  const gst = t.exp ? 0 : num(d.gstPct) || 18;
  const json = JSON.stringify(d);
  const poDate = /^\d{4}-\d{2}-\d{2}$/.test(d.poDate) ? d.poDate : null;
  if (!a.editId && !a.reviseOf && (await one("SELECT 1 AS x FROM proforma_invoices WHERE enquiry_id=$1 AND lower(trim(pi_no))=lower($2) LIMIT 1", [a.enquiryId, d.piNo.trim()]))) {
    return { id: 0, error: `PI ${d.piNo.trim().split("/").pop()} is already saved for this order. Open it from the PI list to Edit or Revise it.` };
  }
  let id: number, oldNo = "", hadAdvance = 0;
  if (a.editId) {
    const cur = await one<{ id: number; pi_no: string | null; adv: number }>("SELECT id, pi_no, COALESCE(advance_received,0)::float8 AS adv FROM proforma_invoices WHERE id=$1 AND enquiry_id=$2", [a.editId, a.enquiryId]);
    oldNo = cur?.pi_no ?? ""; hadAdvance = cur?.adv ?? 0;
    if (!cur) return { id: 0, error: "That PI was not found." };
    await run(
      `UPDATE proforma_invoices SET pi_no=$2, pi_date=$3::date, amount=$4, currency=$5, gst_pct=$6, po_ref=$7, po_date=$8::date, attn=$9, terms=$10, advance_due=$11, unit_id=$12, bill_to_name=$13, doc_json=$14, pdf_url=NULL WHERE id=$1`,
      [cur.id, d.piNo.trim(), d.date, t.grand, d.currency, gst, d.poRef || null, poDate, d.attn || null, d.terms || null, t.adv || null, d.unitId, d.client || null, json]);
    await run("DELETE FROM pi_lines WHERE pi_id=$1", [cur.id]);
    id = cur.id;
  } else {
    let revision = 0, no = d.piNo.trim();
    if (a.reviseOf) {
      const base = await one<{ pi_no: string | null }>("SELECT pi_no FROM proforma_invoices WHERE id=$1 AND enquiry_id=$2", [a.reviseOf, a.enquiryId]);
      if (base?.pi_no) no = base.pi_no;
      const mx = await one<{ n: number | null }>("SELECT max(revision)::int AS n FROM proforma_invoices WHERE enquiry_id=$1 AND pi_no=$2", [a.enquiryId, no]);
      revision = (mx?.n ?? 0) + 1;
    }
    const r = await one<{ id: number }>(
      `INSERT INTO proforma_invoices (enquiry_id, unit_id, pi_no, pi_date, amount, currency, gst_pct, po_ref, po_date, attn, terms, advance_due, source, bill_to_name, revision, revision_note, doc_json)
       VALUES ($1,$2,$3,$4::date,$5,$6,$7,$8,$9::date,$10,$11,$12,'app',$13,$14,$15,$16) RETURNING id`,
      [a.enquiryId, d.unitId, no, d.date, t.grand, d.currency, gst, d.poRef || null, poDate, d.attn || null, d.terms || null, t.adv || null, d.client || null, revision, revision ? d.revisionNote || null : null, json]);
    id = r!.id;
    await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,$2,$3)", [a.enquiryId, revision ? "PI revised" : "PI created", revision ? `${no} · revision ${revision}${d.revisionNote ? " · " + d.revisionNote : ""}` : no]);
  }
  // the money received: on the PI (newest version only) and in the payments, once
  const got = num(d.advanceReceived), by = (d.receivedBy ?? "").trim().slice(0, 40), ref = (d.receivedRef ?? "").trim().slice(0, 80);
  const no = d.piNo.trim(), tag = `Advance against PI ${no}`;
  if (oldNo && oldNo !== no) await run("UPDATE payments SET reference=$3 WHERE enquiry_id=$1 AND reference=$2", [a.enquiryId, `Advance against PI ${oldNo}`, tag]);
  if (got > 0 || (a.editId && hadAdvance > 0)) {
    const on = /^\d{4}-\d{2}-\d{2}$/.test(d.receivedOn ?? "") ? d.receivedOn! : new Date().toISOString().slice(0, 10);
    await run("UPDATE proforma_invoices SET advance_received=NULL, advance_ref=NULL, advance_by=NULL WHERE enquiry_id=$1 AND pi_no=$2 AND id<>$3", [a.enquiryId, no, id]);
    await run("UPDATE proforma_invoices SET advance_received=$2, advance_date=$3::date, advance_by=$4, advance_ref=$5 WHERE id=$1", [id, got > 0 ? got : null, got > 0 ? on : null, got > 0 ? by || null : null, got > 0 ? ref || null : null]);
    // own: this PI's entry in the payments. other: money entered for this order elsewhere (payments screen) that no other PI shows; not counted on a billed order
    const m = (await one<{ own: number; other: number }>(
      `SELECT COALESCE((SELECT sum(amount) FROM payments WHERE enquiry_id=$1 AND reference=$2),0)::float8 AS own,
        CASE WHEN EXISTS (SELECT 1 FROM invoices WHERE enquiry_id=$1) THEN 0
          ELSE GREATEST(0, COALESCE((SELECT sum(amount) FROM payments WHERE enquiry_id=$1 AND reference IS DISTINCT FROM $2),0)
            - COALESCE((SELECT sum(advance_received) FROM proforma_invoices WHERE enquiry_id=$1 AND pi_no IS DISTINCT FROM $3),0)) END::float8 AS other`, [a.enquiryId, tag, no]))!;
    const want = Math.max(0, got - m.other);
    if (Math.abs(want - m.own) > 0.5) {
      await run("DELETE FROM payments WHERE enquiry_id=$1 AND reference=$2", [a.enquiryId, tag]);
      if (want > 0.5) await run("INSERT INTO payments (enquiry_id, paid_on, amount, mode, reference, pay_by, ref_no) VALUES ($1,$2::date,$3,'Advance',$4,$5,$6)", [a.enquiryId, on, want, tag, by || null, ref || null]);
      await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,$2,$3)", [a.enquiryId, m.own > 0 ? "Advance corrected" : "Advance received", `Rs ${Math.round(want).toLocaleString("en-IN")} against PI ${no}${ref ? " · ref " + ref : ""}`]);
    } else if (m.own > 0) await run("UPDATE payments SET paid_on=$3::date, pay_by=$4, ref_no=$5 WHERE enquiry_id=$1 AND reference=$2", [a.enquiryId, tag, on, by || null, ref || null]);
  }
  let ln = 0;
  for (const l of items) { ln++; await run("INSERT INTO pi_lines (pi_id, line_no, description, qty, rate, per) VALUES ($1,$2,$3,$4,$5,$6)", [id, ln, l.desc.trim(), num(l.qty) || 1, num(l.rate), l.per || "Each"]); }
  clearCache();
  return { id };
}
