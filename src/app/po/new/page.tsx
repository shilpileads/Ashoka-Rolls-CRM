import Link from "@/components/NoPrefetchLink";
import { notFound } from "next/navigation";
import { one, query } from "@/lib/db";
import PoUpload from "@/components/PoUpload";
import LinkedDocs from "@/components/LinkedDocs";
import { linkedFor } from "@/lib/linked";
import { EMPTY_PO_FIELDS, type PoFields } from "@/lib/poFields";
import { docHref } from "@/lib/files";

export const dynamic = "force-dynamic";

type PoRow = Record<string, string | number | null>;
const s = (v: string | number | null | undefined) => (v == null ? "" : String(v));

/**
 * Upload a PO, from a company folder or from the tracker: /po/new (&enquiry=ID, &edit=POID or edit=last, &back=/where/to/return).
 * The file, and all the order details in one clean grid; the app fills them in from the file.
 */
export default async function NewPo({ searchParams }: { searchParams: Promise<{ enquiry?: string; edit?: string; back?: string }> }) {
  const sp = await searchParams;
  const eid = parseInt(sp.enquiry ?? "", 10);
  const e = Number.isFinite(eid) ? await one<{ id: number; client: string; subject: string | null; typ: string | null }>("SELECT e.id, c.name AS client, e.subject, e.enquiry_type AS typ FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1", [eid]) : undefined;
  if (Number.isFinite(eid) && !e) notFound();
  const cols = "id, po_no, po_date::text AS po_date, value::float8 AS value, received_via, pdf_url, delivery_date::text AS delivery_date, payment_terms, bill_name, gst_no, contact, bill_address, delivery_address, notes, job_card_no, challan_in_no, challan_in_date::text AS challan_in_date, received_on::text AS received_on, unit, extra_json";
  const po = sp.edit && e
    ? await one<PoRow>(
        sp.edit === "last" ? `SELECT ${cols} FROM purchase_orders WHERE enquiry_id=$1 ORDER BY po_date DESC NULLS LAST, id DESC LIMIT 1` : `SELECT ${cols} FROM purchase_orders WHERE enquiry_id=$1 AND id=$2`,
        sp.edit === "last" ? [eid] : [eid, parseInt(sp.edit, 10) || 0])
    : undefined;
  const back = sp.back && /^\/(?!\/)/.test(sp.back) ? sp.back : "/desk/po";
  const have = po ? docHref(String(po.pdf_url ?? "")) : null;
  const initial: PoFields | undefined = po ? {
    ...EMPTY_PO_FIELDS, po_no: s(po.po_no), po_date: s(po.po_date), value: s(po.value), received_via: s(po.received_via) || "email", delivery_date: s(po.delivery_date), payment_terms: s(po.payment_terms),
    bill_name: s(po.bill_name), gst_no: s(po.gst_no), contact: s(po.contact), bill_address: s(po.bill_address), delivery_address: s(po.delivery_address), notes: s(po.notes),
    job_card_no: s(po.job_card_no), challan_in_no: s(po.challan_in_no), challan_in_date: s(po.challan_in_date), received_on: s(po.received_on), unit: s(po.unit),
  } : undefined;
  const savedLines = po ? await query<{ description: string | null; roller: string | null; work: string | null; dia: number | null; fl: number | null; qty: number | null; rate: number | null; hsn: string | null }>("SELECT description, roller, work, dia::float8 AS dia, fl::float8 AS fl, qty::float8 AS qty, rate::float8 AS rate, hsn FROM po_lines WHERE po_id=$1 ORDER BY line_no", [Number(po.id)]) : [];
  const initialLines = savedLines.map((l) => ({ description: l.description ?? "", roller: l.roller ?? "", work: l.work ?? "", dia: l.dia != null ? String(l.dia) : "", fl: l.fl != null ? String(l.fl) : "", qty: l.qty != null ? String(l.qty) : "", rate: l.rate != null ? String(l.rate) : "", hsn: l.hsn ?? "" }));
  let custom: { label: string; value: string }[] = [];
  try { const j = JSON.parse(String(po?.extra_json ?? "[]")); if (Array.isArray(j)) custom = j.map((x: { label?: unknown; value?: unknown }) => ({ label: String(x.label ?? ""), value: String(x.value ?? "") })); } catch { custom = []; }
  return (
    <>
      <div className="mb-2 text-[12px]"><Link href={back} className="text-stone-600 hover:text-red-700">← Back</Link></div>
      <div className="mx-auto mb-6 max-w-5xl">
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">{po ? "Edit PO" : "Upload PO"}</h1>
        {e ? <div className="mt-0.5 text-[14px] text-stone-700">{e.client}{e.subject ? <span className="text-stone-500"> · {e.subject}</span> : null}</div> : <div className="mt-0.5 text-[14px] text-stone-700">Choose the file and the app finds the company, enquiry and quotation it belongs to, and fills in the order details.</div>}
        {have ? <div className="mt-1 text-[13px]">Current file: <a href={have} target="_blank" className="font-semibold text-red-700 underline">open the PO</a></div> : null}
      </div>
      {e && po ? <LinkedDocs l={(await linkedFor([e.id])).get(e.id)} className="mx-auto mb-6 max-w-5xl" /> : null}
      <PoUpload preset={e ? { id: e.id, company: e.client, label: e.subject ?? "", typ: e.typ } : null} editId={po ? Number(po.id) : null} back={back} hasFile={!!have} initial={initial} initialCustom={custom} initialLines={initialLines} />
    </>
  );
}
