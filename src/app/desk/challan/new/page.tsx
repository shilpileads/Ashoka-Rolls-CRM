import Link from "@/components/NoPrefetchLink";
import { notFound } from "next/navigation";
import { listUsers } from "@/lib/data";
import { one, query } from "@/lib/db";
import { docHref } from "@/lib/files";
import { challanForEnquiry } from "@/lib/linked";
import ChallanStart from "@/components/desk/ChallanStart";

export const dynamic = "force-dynamic";

/** Upload or type the challan the rollers came on, laid out like the PO upload.
 *  ?enquiry= : it belongs to that enquiry. ?jobcard= : the challan is already in the app, only its copy is added. Otherwise the app finds the enquiry. */
export default async function NewChallan({ searchParams }: { searchParams: Promise<{ enquiry?: string; company?: string; jobcard?: string; party?: string }> }) {
  const sp = await searchParams;
  const num = (v?: string) => (v && /^\d+$/.test(v) ? parseInt(v, 10) : null);
  const coId = num(sp.company), cardId = num(sp.jobcard);
  const card = cardId ? await one<{ id: number; client_id: number | null; company: string; enquiry_id: number | null; job_no: string | null; challan_in_no: string | null; d: string | null; r: string | null; unit: string | null; po_ref: string | null; remarks: string | null; vehicle_no: string | null; transporter: string | null; eway_no: string | null; rb: string | null; declared_value: number | null; file_url: string | null }>(
    `SELECT jc.id, jc.client_id, COALESCE(c.name, jc.party_name) AS company, jc.enquiry_id, jc.job_no, jc.challan_in_no, jc.challan_in_date::text AS d, jc.received_on::text AS r, jc.unit, jc.po_ref, jc.remarks, jc.vehicle_no, jc.transporter, jc.eway_no, jc.return_by::text AS rb, jc.declared_value, jc.file_url
     FROM jobcards jc LEFT JOIN clients c ON c.id=jc.client_id WHERE jc.id=$1`, [cardId]) : null;
  if (cardId && !card) notFound();
  const enqId = card?.enquiry_id ?? num(sp.enquiry);
  const known = enqId ? await challanForEnquiry(enqId) : null;
  const co = !known && coId ? await one<{ name: string }>("SELECT name FROM clients WHERE id=$1", [coId]) : null;
  const cardRolls = card ? await query<{ roll_name: string | null; job_work: string | null; qty_in: number; initial_dia: number | null; finish_dia: number | null; face_len: number | null; camber: string | null; hardness: string | null; thickness: string | null; rubber_type: string | null; journal_repair: string | null; roller_job_no: string | null; remark: string | null }>(
    "SELECT roll_name, job_work, qty_in, initial_dia::float8 AS initial_dia, finish_dia::float8 AS finish_dia, face_len::float8 AS face_len, camber, hardness, thickness, rubber_type, journal_repair, roller_job_no, remark FROM jobcard_rollers WHERE jobcard_id=$1 ORDER BY line_no", [card.id]) : [];
  const saved = known && !card ? await query<{ id: number; challan_in_no: string | null; job_no: string | null; file_url: string | null }>("SELECT id, challan_in_no, job_no, file_url FROM jobcards WHERE enquiry_id=$1 ORDER BY id DESC", [known.enquiry.enquiryId]) : [];
  const users = await listUsers();
  const managers = users.filter((u) => ["sales", "admin"].includes(String(u.role))).map((u) => ({ id: u.id, name: u.name }));
  const company = card?.company ?? co?.name ?? sp.party ?? "";
  const prefill = card ? {
    company: card.company, challanNo: card.challan_in_no ?? "", date: card.d ?? "", receivedOn: card.r ?? "", unit: (card.unit === "Ahmedabad" ? "Ahmedabad" : "Ghaziabad") as "Ahmedabad" | "Ghaziabad", poRef: card.po_ref ?? known?.prefill.poRef ?? "", remarks: card.remarks ?? "",
    jobCardNo: card.job_no ?? "", vehicleNo: card.vehicle_no ?? "", transporter: card.transporter ?? "", ewayNo: card.eway_no ?? "", returnBy: card.rb ?? "", value: card.declared_value,
    address: known?.prefill.address ?? "", city: known?.prefill.city ?? "", state: known?.prefill.state ?? "", gstNo: known?.prefill.gstNo ?? "",
    lines: cardRolls.map((r) => ({ roller: r.roll_name ?? "", work: r.job_work ?? "", qty: r.qty_in, dia: r.initial_dia, finishDia: r.finish_dia, fl: r.face_len, camber: r.camber ?? "", hardness: r.hardness ?? "", thickness: r.thickness ?? "", rubber: r.rubber_type ?? "", journalRepair: r.journal_repair ?? "", jobNo: r.roller_job_no ?? "", remark: r.remark ?? "" })),
  } : known ? known.prefill : { company };
  const back = card?.client_id ? `/jobwork/${card.client_id}?show=all&open=${card.id}` : known ? `/enquiries/${known.enquiry.enquiryId}` : coId ? `/desk/challan?company=${coId}` : "/desk/challan";
  const have = card ? docHref(card.file_url) : null;
  return (
    <>
      <div className="mb-2 text-[12px]"><Link href={back} className="text-stone-600 hover:text-red-700">← Back</Link></div>
      <div className="mx-auto mb-6 max-w-5xl">
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">{card ? `Add the copy of challan ${card.challan_in_no ?? ""}` : "Upload challan"}</h1>
        {known || card ? <div className="mt-0.5 text-[14px] text-stone-700">{known?.enquiry.company ?? card?.company}{known?.enquiry.label ? <span className="text-stone-500"> · {known.enquiry.label}</span> : null}</div> : null}
        {have ? <div className="mt-1 text-[13px]">Current copy: <a href={have} target="_blank" className="font-semibold text-red-700 underline">view</a> · <a href={`${have}&dl=1`} className="font-semibold text-red-700 underline">download</a></div> : null}
      </div>
      {saved.length ? (
        <div className="mx-auto mb-6 max-w-5xl rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-[14px] text-emerald-950">
          {saved.map((j) => { const f = docHref(j.file_url); return (
            <div key={j.id} className="flex flex-wrap items-center gap-3"><b>Saved challan {j.challan_in_no ?? ""}</b>{j.job_no ? <span>Job card {j.job_no}</span> : null}
              {f ? <><a href={`${f}&dl=1`} className="font-semibold text-red-700 underline">Download copy</a><a href={f} target="_blank" className="font-semibold text-red-700 underline">View</a></> : <Link href={`/desk/challan/new?jobcard=${j.id}`} className="font-semibold text-red-700 underline">Add copy</Link>}</div>
          ); })}
        </div>
      ) : null}
      <ChallanStart key={`${enqId ?? ""}-${cardId ?? ""}`} managers={managers} enquiry={known?.enquiry ?? null} prefill={prefill} linked={known?.linked ?? null} existing={card?.id ?? null} back={back} />
    </>
  );
}
