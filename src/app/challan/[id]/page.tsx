import Link from "@/components/NoPrefetchLink";
import { notFound } from "next/navigation";
import LinkedDocs from "@/components/LinkedDocs";
import { one, query } from "@/lib/db";
import { docHref } from "@/lib/files";
import { linkedFor } from "@/lib/linked";
import { fmtDate } from "@/components/ui";

export const dynamic = "force-dynamic";

type Card = { id: number; client_id: number | null; company: string; enquiry_id: number | null; job_no: string | null; no: string | null; d: string | null; received: string | null; unit: string | null; po_ref: string | null; remarks: string | null; vehicle_no: string | null; transporter: string | null; eway_no: string | null; return_by: string | null; declared_value: number | null; file_url: string | null; extra_json: string | null; typ: string | null; subject: string | null };
type Roll = Record<string, string | number | null>;

const ROLL_COLS: [string, string][] = [["roll_name", "Roller"], ["job_work", "Type of work"], ["qty_in", "Qty"], ["initial_dia", "Dia (mm)"], ["finish_dia", "Finish dia"], ["face_len", "Face length"], ["thickness", "Thickness"], ["rubber_type", "Rubber"], ["hardness", "Hardness"], ["camber", "Camber"], ["journal_repair", "Journal repair"], ["roller_job_no", "Job no."], ["remark", "Remark"]];

/** One challan the rollers came on: its details, its rollers and the file itself, with the enquiry's other papers one click away. */
export default async function ChallanPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ back?: string }> }) {
  const id = parseInt((await params).id, 10);
  if (!Number.isInteger(id)) notFound();
  const c = await one<Card>(
    `SELECT j.id, j.client_id, COALESCE(cl.name, j.party_name) AS company, j.enquiry_id, j.job_no, j.challan_in_no AS no, j.challan_in_date::text AS d, j.received_on::text AS received, j.unit, j.po_ref, j.remarks, j.vehicle_no, j.transporter, j.eway_no,
            j.return_by::text AS return_by, j.declared_value::float8 AS declared_value, j.file_url, j.extra_json, e.enquiry_type AS typ, e.subject
     FROM jobcards j LEFT JOIN clients cl ON cl.id=j.client_id LEFT JOIN enquiries e ON e.id=j.enquiry_id WHERE j.id=$1`, [id]);
  if (!c) notFound();
  const rolls = await query<Roll>(
    "SELECT roll_name, job_work, qty_in, initial_dia::float8 AS initial_dia, finish_dia::float8 AS finish_dia, face_len::float8 AS face_len, camber, hardness, thickness, rubber_type, journal_repair, roller_job_no, remark FROM jobcard_rollers WHERE jobcard_id=$1 ORDER BY line_no", [id]);
  // the copy: the file kept on the challan, else a challan file filed on the same enquiry
  const other = c.enquiry_id ? await query<{ url: string; name: string | null }>("SELECT url, name FROM documents WHERE enquiry_id=$1 AND kind='challan' ORDER BY id DESC", [c.enquiry_id]) : [];
  const file = docHref(c.file_url) ?? docHref(other[0]?.url);
  const name = decodeURIComponent(String(c.file_url ?? other[0]?.url ?? "")).split(/[\\/]/).pop() ?? "";
  const isImage = /\.(png|jpe?g|gif|webp|bmp)$/i.test(name), isPdf = /\.pdf$/i.test(name);
  const back = (await searchParams).back, backTo = back && /^\/(?!\/)/.test(back) ? back : "/desk/challan";
  let extra: { label: string; value: string }[] = [];
  try { const x = JSON.parse(c.extra_json ?? "[]"); if (Array.isArray(x)) extra = x; } catch { extra = []; }
  const facts: [string, string][] = ([
    ["Challan no.", c.no], ["Challan date", c.d ? fmtDate(c.d) : null], ["Rollers received on", c.received ? fmtDate(c.received) : null], ["Job card no.", c.job_no], ["Our unit", c.unit], ["PO / order ref.", c.po_ref],
    ["Vehicle no.", c.vehicle_no], ["Transporter", c.transporter], ["E-way bill no.", c.eway_no], ["Return by", c.return_by ? fmtDate(c.return_by) : null], ["Declared value", c.declared_value ? `₹${Math.round(c.declared_value).toLocaleString("en-IN")}` : null], ["Remarks", c.remarks],
    ...extra.map((x) => [x.label, x.value] as [string, string]),
  ] as [string, string | null][]).filter((x): x is [string, string] => !!x[1]);
  const cols = ROLL_COLS.filter(([k]) => rolls.some((r) => r[k] !== null && r[k] !== ""));
  const btn = "rounded-lg border border-stone-300 bg-white px-3.5 py-1.5 text-[13px] font-semibold text-stone-800 hover:border-red-400 hover:text-red-700";
  return (
    <>
      <div className="mb-2 text-[12px]"><Link href={backTo} className="text-stone-600 hover:text-red-700">← Back</Link></div>
      <div className="mx-auto mb-6 max-w-5xl">
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">Challan {c.no ?? "(no number)"}</h1>
        <div className="mt-0.5 text-[14px] text-stone-700">{c.company}{c.subject ? <span className="text-stone-500"> · {c.subject}</span> : null}</div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {file ? <><a href={file} target="_blank" className={btn}>Open challan</a><a href={file.startsWith("/api/file") ? `${file}&dl=1` : file} className={btn}>Download</a></> : <span className="text-[13px] font-semibold text-amber-800">No copy uploaded yet.</span>}
          <Link href={`/desk/challan/new?jobcard=${c.id}`} className={btn}>{file ? "Replace the copy" : "Upload the copy"}</Link>
          {c.client_id ? <Link href={`/jobwork/${c.client_id}?show=all&open=${c.id}`} className={btn}>Job card</Link> : null}
        </div>
      </div>
      {c.enquiry_id ? <LinkedDocs l={(await linkedFor([c.enquiry_id])).get(c.enquiry_id)} className="mx-auto mb-6 max-w-5xl" /> : null}
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="grid gap-x-8 gap-y-4 rounded-xl border border-stone-300 bg-white p-4 sm:grid-cols-2 lg:grid-cols-3">
          {facts.map(([k, v], i) => <div key={i}><div className="text-[12px] font-semibold text-stone-600">{k}</div><div className="text-[14.5px] font-medium text-stone-950">{v}</div></div>)}
        </div>
        {rolls.length ? (
          <div className="overflow-x-auto rounded-xl border border-stone-300 bg-white">
            <table className="w-full text-[13.5px] text-stone-950">
              <thead><tr className="border-b border-stone-300 bg-stone-100 text-left text-[11px] uppercase tracking-wide">{cols.map(([k, l]) => <th key={k} className="px-3 py-2">{l}</th>)}</tr></thead>
              <tbody>{rolls.map((r, i) => <tr key={i} className="border-b border-stone-200 last:border-b-0">{cols.map(([k]) => <td key={k} className="px-3 py-2 align-top">{r[k] ?? "—"}</td>)}</tr>)}</tbody>
            </table>
          </div>
        ) : null}
        {file && isImage ? (/* eslint-disable-next-line @next/next/no-img-element */ <img src={file} alt={`Challan ${c.no ?? ""}`} className="max-w-full rounded-xl border border-stone-300" />) : null}
        {file && isPdf ? <iframe src={file} title={`Challan ${c.no ?? ""}`} className="h-[80vh] w-full rounded-xl border border-stone-300 bg-white" /> : null}
      </div>
    </>
  );
}
