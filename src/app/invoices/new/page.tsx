import Link from "@/components/NoPrefetchLink";
import { notFound } from "next/navigation";
import { one, query } from "@/lib/db";
import { PageHead } from "@/components/ui";
import LinesEditor, { LineInit } from "@/components/LinesEditor";
import { createInvoice } from "@/lib/orderActions";
import { fyOf, isInterstate, nextNumber } from "@/lib/docs";
import { billNames } from "@/lib/names";

export const dynamic = "force-dynamic";
const box = "w-full rounded-md border border-stone-300 bg-white px-2 py-1.5 text-[13px]";
const lab = "mb-0.5 block text-[11px] font-semibold uppercase tracking-wide text-stone-600";

export default async function NewInvoice({ searchParams }: { searchParams: Promise<{ dispatch?: string; enquiry?: string; err?: string }> }) {
  const sp = await searchParams; const did = parseInt(sp.dispatch ?? "", 10); const eid0 = parseInt(sp.enquiry ?? "", 10);
  const d = Number.isFinite(did) ? await one<{ id: number; challan_out_no: string; out_date: string | null; client_id: number; invoice_no: string | null }>("SELECT id, challan_out_no, out_date::text, client_id, invoice_no FROM jw_dispatches WHERE id=$1", [did]) : undefined;
  const enq = Number.isFinite(eid0) ? await one<{ id: number; client_id: number }>("SELECT id, client_id FROM enquiries WHERE id=$1", [eid0]) : undefined;
  const clientId = d?.client_id ?? enq?.client_id; if (!clientId) notFound();
  const names = await billNames(clientId);
  const co = await one<{ name: string; gst_no: string | null; state: string | null }>("SELECT name, gst_no, state FROM clients WHERE id=$1", [clientId]);
  const units = await query<{ id: number; name: string; gst_no: string }>("SELECT id, name, gst_no FROM units ORDER BY id");

  let rows: { roller: number; desc: string; qty: number; rate: number; unit: string | null; challanIn: string; po: string | null }[] = [];
  if (d) {
    const rs = await query<{ roller: number; roll_name: string | null; job_work: string | null; initial_dia: number | null; finish_dia: number | null; face_len: number | null; qty: number; unit: string | null; challan_in_no: string | null; po_ref: string | null }>(
      `SELECT ro.id AS roller, ro.roll_name, ro.job_work, ro.initial_dia, ro.finish_dia, ro.face_len, l.qty_out AS qty, jc.unit, jc.challan_in_no, jc.po_ref
       FROM jw_dispatch_lines l JOIN jobcard_rollers ro ON ro.id=l.roller_id JOIN jobcards jc ON jc.id=ro.jobcard_id WHERE l.dispatch_id=$1 ORDER BY jc.challan_in_date, ro.line_no`, [d.id]);
    for (const r of rs) {
      const q = r.roll_name ? await one<{ unit_price: number }>("SELECT ql.unit_price::float8 FROM quote_lines ql JOIN quotes q ON q.id=ql.quote_id JOIN enquiries e ON e.id=q.enquiry_id WHERE e.client_id=$1 AND ql.description ILIKE '%'||$2||'%' ORDER BY q.quote_date DESC, q.id DESC LIMIT 1", [clientId, r.roll_name]) : undefined;
      rows.push({ roller: r.roller, desc: [r.job_work, r.roll_name, [r.initial_dia, r.finish_dia && `to ${r.finish_dia}`].filter(Boolean).join(" ") + (r.face_len ? ` × ${r.face_len}` : "")].filter((x) => x && String(x).trim()).join(" · "), qty: r.qty, rate: q?.unit_price ?? 0, unit: r.unit, challanIn: r.challan_in_no ?? "", po: r.po_ref });
    }
  }
  const unitId = rows[0]?.unit === "Ghaziabad" ? 2 : 1;
  const today = new Date().toISOString().slice(0, 10); const fy = fyOf(today).short;
  const suggested = await nextNumber("invoices", "invoice_no", unitId === 2 ? `UP/J/${fy}/` : `J/${fy}/`, unitId === 2 ? 2 : 3);
  const challanIns = [...new Set(rows.map((r) => r.challanIn).filter(Boolean))];
  const init: LineInit[] = rows.map((r) => ({ desc: r.desc, hsn: "998898", qty: r.qty, rate: r.rate, per: "Nos", roller: r.roller }));
  const unit = units.find((u) => u.id === unitId); const inter = isInterstate(unit?.gst_no ?? null, co?.gst_no ?? null);
  return (
    <>
      <div className="mb-1 text-[12px]"><Link href={d ? `/jobwork/${clientId}` : `/enquiries/${enq?.id}`} className="text-stone-600 hover:text-red-700">← {co?.name}</Link></div>
      <PageHead title="New tax invoice" sub={d ? `For the rollers that went out on challan ${d.challan_out_no}${challanIns.length > 1 ? ` — they came in on ${challanIns.length} different challans (${challanIns.join(", ")}). An invoice should normally cover one incoming challan.` : challanIns.length ? `, which came in on challan ${challanIns[0]}.` : "."}` : `For ${co?.name}.`} />
      {sp.err && <div className="mb-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-800">{sp.err}</div>}
      {d?.invoice_no && <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] font-medium text-amber-900">This challan already has invoice {d.invoice_no}.</div>}
      <form action={createInvoice} className="space-y-4">
        <input type="hidden" name="client_id" value={clientId} />
        {enq && <input type="hidden" name="enquiry_id" value={enq.id} />}
        {d && <input type="hidden" name="dispatch_id" value={d.id} />}
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-stone-300 bg-white p-4 md:grid-cols-4">
          <div><label className={lab}>Invoice number</label><input name="invoice_no" defaultValue={suggested} className={box} /></div>
          <div><label className={lab}>Date</label><input type="date" name="invoice_date" defaultValue={today} className={box} /></div>
          {names.length > 1 && <div className="col-span-2"><label className={lab}>Bill to (company name)</label><select name="bill_to_name" defaultValue={names[0]} className={box}>{names.map((n) => <option key={n}>{n}</option>)}</select></div>}
          <div><label className={lab}>From unit</label><select name="unit_id" defaultValue={unitId} className={box}>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></div>
          <div><label className={lab}>GST %</label><input name="gst_pct" type="number" step="any" defaultValue={18} className={box} /></div>
          <div><label className={lab}>Client PO / order no.</label><input name="po_ref" defaultValue={[...new Set(rows.map((r) => r.po).filter(Boolean))].join(", ")} className={box} /></div>
          <div><label className={lab}>PO date</label><input type="date" name="po_date" className={box} /></div>
          <div className="col-span-2"><label className={lab}>Challan reference</label><input name="challan_ref" defaultValue={d ? `Out ${d.challan_out_no}${challanIns.length ? ` · In ${challanIns.join(", ")}` : ""}` : ""} className={box} /></div>
          <div><label className={lab}>Packing / freight (Rs)</label><input name="other_charges" type="number" step="any" className={box} /></div>
          <div><label className={lab}>Charge label</label><input name="other_label" placeholder="Packing" className={box} /></div>
          <div><label className={lab}>Place of supply</label><input name="place_of_supply" defaultValue={co?.state ?? ""} className={box} /></div>
          <div className="col-span-2"><label className={lab}>Tax type</label><select name="interstate" defaultValue="" className={box}><option value="">{co?.gst_no ? (inter ? "Automatic: other state, IGST" : "Automatic: same state, CGST + SGST") : "Automatic (buyer GST number not on file: CGST + SGST)"}</option><option value="0">Same state: CGST + SGST</option><option value="1">Other state: IGST</option></select></div>
        </div>
        <LinesEditor initial={init} showHsn defaultPer="Nos" />
        {rows.some((r) => !r.rate) && <p className="text-[12px] text-amber-800">Rates were filled from this company&apos;s earlier quotations where a roller name matched. Lines with no rate need one before you can save.</p>}
        <button className="rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700">Create invoice</button>
      </form>
    </>
  );
}
