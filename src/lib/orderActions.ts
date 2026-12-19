"use server";
import { redirect } from "next/navigation";
import { one, query, run } from "./db";
import { enquiryForInvoice, fyOf, isInterstate, nextNumber } from "./docs";
import { savePiDoc, type PiDocState } from "./piDoc";

const s = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" ? v.trim() : ""; };
const n = (f: FormData, k: string) => { const v = parseFloat(s(f, k).replace(/,/g, "")); return Number.isFinite(v) ? v : null; };
const dt = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const today = () => new Date().toISOString().slice(0, 10);

function readLines(f: FormData) {
  const count = parseInt(s(f, "lines"), 10) || 0; const out: { description: string; hsn: string; qty: number; rate: number; per: string; roller: number | null }[] = [];
  for (let i = 0; i < count; i++) { const d = s(f, `l${i}_desc`); if (!d) continue; out.push({ description: d, hsn: s(f, `l${i}_hsn`), qty: n(f, `l${i}_qty`) ?? 1, rate: n(f, `l${i}_rate`) ?? 0, per: s(f, `l${i}_per`) || "Each", roller: parseInt(s(f, `l${i}_roller`), 10) || null }); }
  return out;
}

/** A new proforma invoice with its lines. The enquiry moves on to "PI sent" only when someone marks it sent. */
export async function createPi(f: FormData) {
  const eid = parseInt(s(f, "enquiry_id"), 10);
  const lines = readLines(f);
  const reviseOf = parseInt(s(f, "revise_of"), 10);
  if (!Number.isFinite(eid)) redirect("/");
  if (!lines.length) redirect(`/pi/new?enquiry=${eid}&err=${encodeURIComponent("Add at least one line.")}`);
  const date = dt(s(f, "pi_date")) ?? today(); const cur = s(f, "currency") || "INR";
  const unit = parseInt(s(f, "unit_id"), 10) || null;
  const gst = cur === "INR" ? n(f, "gst_pct") ?? 18 : 0;
  const basic = lines.reduce((a, l) => a + l.qty * l.rate, 0); const grand = basic + basic * gst / 100;
  const adv = s(f, "advance_pct") ? grand * (n(f, "advance_pct") ?? 0) / 100 : n(f, "advance_due");
  let piNo = s(f, "pi_no");
  if (!piNo) { const fy = fyOf(date).long.replace("-", "-"); piNo = await nextNumber("proforma_invoices", "pi_no", cur === "INR" ? `ARLLP/${fy}/M` : "ARLLC/PI/", cur === "INR" ? 3 : 2); }
  // a revision keeps the PI's number; only the revision count goes up
  let revision = 0;
  if (Number.isFinite(reviseOf)) {
    const base = await one<{ pi_no: string | null }>("SELECT pi_no FROM proforma_invoices WHERE id=$1 AND enquiry_id=$2", [reviseOf, eid]);
    if (base?.pi_no) piNo = base.pi_no;
    const mx = await one<{ n: number | null }>("SELECT max(revision)::int AS n FROM proforma_invoices WHERE enquiry_id=$1 AND pi_no=$2", [eid, piNo]);
    revision = (mx?.n ?? 0) + 1;
  }
  const r = await one<{ id: number }>(
    `INSERT INTO proforma_invoices (enquiry_id, po_id, quote_id, unit_id, pi_no, pi_date, amount, currency, gst_pct, po_ref, po_date, attn, terms, advance_due, source, bill_to_name, revision, revision_note)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'app',$15,$16,$17) RETURNING id`,
    [eid, parseInt(s(f, "po_id"), 10) || null, parseInt(s(f, "quote_id"), 10) || null, unit, piNo, date, grand, cur, gst, s(f, "po_ref") || null, dt(s(f, "po_date")), s(f, "attn") || null, s(f, "terms") || null, adv, s(f, "bill_to_name") || null, revision, revision ? s(f, "revision_note") || null : null]);
  let ln = 0; for (const l of lines) { ln++; await run("INSERT INTO pi_lines (pi_id, line_no, description, qty, rate, per, hsn) VALUES ($1,$2,$3,$4,$5,$6,$7)", [r!.id, ln, l.description, l.qty, l.rate, l.per, l.hsn || null]); }
  await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,$2,$3)", [eid, revision ? "PI revised" : "PI created", revision ? `${piNo} · revision ${revision}${s(f, "revision_note") ? " · " + s(f, "revision_note") : ""}` : piNo]);
  redirect(`/pi/${r!.id}`);
}

/** Record that the PI went out (and how), and/or that the advance arrived. */
export async function updatePi(f: FormData) {
  const id = parseInt(s(f, "id"), 10); const p = await one<{ enquiry_id: number }>("SELECT enquiry_id FROM proforma_invoices WHERE id=$1", [id]);
  if (!p) redirect("/");
  if (s(f, "op") === "sent") {
    await run("UPDATE proforma_invoices SET sent_via=$2, sent_on=$3 WHERE id=$1", [id, s(f, "sent_via") || "email", dt(s(f, "sent_on")) ?? today()]);
    await run("UPDATE enquiries SET stage=CASE WHEN stage IN ('enquiry','quoted','revised','po') THEN 'pi' ELSE stage END WHERE id=$1", [p.enquiry_id]);
  }
  if (s(f, "op") === "advance") {
    const amt = n(f, "advance_received") ?? 0;
    if (amt <= 0) redirect(`/pi/${id}?err=${encodeURIComponent("Type the amount received.")}`);
    // each payment is added to what was already received
    await run("UPDATE proforma_invoices SET advance_received=COALESCE(advance_received,0)+$2, advance_date=$3, advance_by=$4, advance_ref=$5 WHERE id=$1", [id, amt, dt(s(f, "advance_date")) ?? today(), s(f, "mode") || null, s(f, "ref_no") || null]);
    await run("INSERT INTO payments (enquiry_id, paid_on, amount, mode, reference, pay_by, ref_no) VALUES ($1,$2,$3,'Advance',$4,$5,$6)", [p.enquiry_id, dt(s(f, "advance_date")) ?? today(), amt, `Advance against PI ${s(f, "pi_no")}`, s(f, "mode") || null, s(f, "ref_no") || null]);
  }
  redirect(`/pi/${id}?done=1`);
}

/** A tax invoice with lines, optionally built from the rollers that went out on one outgoing challan. */
export async function createInvoice(f: FormData) {
  const dispatch = parseInt(s(f, "dispatch_id"), 10) || null; const clientId = parseInt(s(f, "client_id"), 10);
  let eid = parseInt(s(f, "enquiry_id"), 10); if (!Number.isFinite(eid) && Number.isFinite(clientId)) eid = await enquiryForInvoice(clientId);
  const back = `/invoices/new?${dispatch ? `dispatch=${dispatch}` : `enquiry=${eid}`}`;
  const lines = readLines(f);
  if (!Number.isFinite(eid)) redirect("/");
  if (!lines.length) redirect(`${back}&err=${encodeURIComponent("Add at least one line.")}`);
  if (lines.some((l) => l.rate <= 0)) redirect(`${back}&err=${encodeURIComponent("Every line needs a rate.")}`);
  const date = dt(s(f, "invoice_date")) ?? today(); const unitId = parseInt(s(f, "unit_id"), 10) || null;
  const unit = unitId ? await one<{ gst_no: string }>("SELECT gst_no FROM units WHERE id=$1", [unitId]) : undefined;
  const buyer = await one<{ gst_no: string | null; state: string | null }>("SELECT c.gst_no, c.state FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1", [eid]);
  const forced = s(f, "interstate"); // "1" other state, "0" same state, "" work it out from the GST numbers
  const inter = forced === "1" ? true : forced === "0" ? false : isInterstate(unit?.gst_no ?? null, buyer?.gst_no ?? null);
  const gst = n(f, "gst_pct") ?? 18; const other = n(f, "other_charges") ?? 0;
  const basic = lines.reduce((a, l) => a + l.qty * l.rate, 0); const amount = Math.round((basic + other) * (1 + gst / 100));
  let no = s(f, "invoice_no");
  if (!no) { const fy = fyOf(date).short; no = await nextNumber("invoices", "invoice_no", unitId === 2 ? `UP/J/${fy}/` : `J/${fy}/`, unitId === 2 ? 2 : 3); }
  const dup = await one<{ id: number }>("SELECT id FROM invoices WHERE invoice_no=$1 LIMIT 1", [no]);
  if (dup) redirect(`${back}&err=${encodeURIComponent(`Invoice number ${no} is already used. Change it.`)}`);
  const r = await one<{ id: number }>(
    `INSERT INTO invoices (enquiry_id, invoice_no, invoice_date, amount, unit_id, dispatch_id, po_ref, po_date, challan_ref, gst_pct, place_of_supply, interstate, other_charges, other_label, source, bill_to_name)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,'app',$15) RETURNING id`,
    [eid, no, date, amount, unitId, dispatch, s(f, "po_ref") || null, dt(s(f, "po_date")), s(f, "challan_ref") || null, gst, s(f, "place_of_supply") || buyer?.state || null, inter, other, s(f, "other_label") || null, s(f, "bill_to_name") || null]);
  let ln = 0; for (const l of lines) { ln++; await run("INSERT INTO invoice_lines (invoice_id, line_no, description, hsn, qty, rate, per, roller_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [r!.id, ln, l.description, l.hsn || null, l.qty, l.rate, l.per || "Nos", l.roller]); }
  if (dispatch) await run("UPDATE jw_dispatches SET invoice_id=$2, invoice_no=$3 WHERE id=$1", [dispatch, r!.id, no]);
  await run("UPDATE enquiries SET stage=CASE WHEN stage<>'paid' THEN 'invoiced' ELSE stage END, status='won' WHERE id=$1", [eid]);
  await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Tax invoice created',$2)", [eid, no]);
  redirect(`/invoices/${r!.id}`);
}


/** Saves a PI from the document editor: a new one, a change to an existing one (edit_id), or a revision of one (revise_of). "then=pdf" opens its PDF afterwards. */
export async function savePiDocAction(f: FormData) {
  const eid = parseInt(s(f, "enquiry_id"), 10);
  if (!Number.isFinite(eid)) redirect("/");
  const editId = parseInt(s(f, "edit_id"), 10) || null, reviseOf = parseInt(s(f, "revise_of"), 10) || null;
  const back = `/pi/new?enquiry=${eid}${editId ? `&edit=${editId}` : ""}${reviseOf ? `&revise=${reviseOf}` : ""}`;
  let doc: PiDocState;
  try { doc = JSON.parse(s(f, "doc")) as PiDocState; } catch { redirect(`${back}&err=${encodeURIComponent("The PI could not be read. Reload the page and try again.")}`); }
  const r = await savePiDoc({ doc, enquiryId: eid, editId, reviseOf });
  if (r.error) redirect(`${back}&err=${encodeURIComponent(r.error)}`);
  redirect(s(f, "then") === "pdf" ? `/api/doc/pi/${r.id}` : `/pi/${r.id}?done=1`);
}
