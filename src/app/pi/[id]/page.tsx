import Link from "@/components/NoPrefetchLink";
import { notFound } from "next/navigation";
import { one, query } from "@/lib/db";
import { PageHead, fmtDate } from "@/components/ui";
import { updatePi } from "@/lib/orderActions";
import LinkedDocs from "@/components/LinkedDocs";
import { linkedFor } from "@/lib/linked";
import PiActions from "@/components/PiActions";
import RemovePi from "@/components/RemovePi";
import { piBarData } from "@/lib/piBar";
import { sameNumber } from "@/lib/piSame";
import type { PiFields } from "@/lib/piTypes";
import type { PiDocState } from "@/lib/piDoc";

export const dynamic = "force-dynamic";
const box = "rounded-md border border-stone-300 bg-white px-2 py-1.5 text-[13px]";
const lab = "mb-0.5 block text-[11px] font-semibold uppercase tracking-wide text-stone-600";
const parse = <T,>(v: unknown): T | null => { try { return v ? (JSON.parse(String(v)) as T) : null; } catch { return null; } };
type Field = [string, string | number | null | undefined];
const th = "border-b border-stone-300 bg-stone-50 px-3 py-2 text-left text-[11.5px] font-bold uppercase tracking-wide text-stone-600";
/** One line of the PI sheet: the name on the left, the value on the right. */
function SheetRow({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return <div className={`flex items-baseline justify-between gap-4 border-t border-stone-200 px-4 py-2 first:border-t-0 ${strong ? "bg-stone-50 font-bold" : ""}`}><span className="text-stone-700">{label}</span><span className="text-right font-semibold tabular-nums text-stone-950">{value || "—"}</span></div>;
}
const WORK_NAME: Record<string, string> = { grinding: "Grinding", recoating: "Re-coating", repair: "Repair", new: "New roll" };

export default async function PiPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ done?: string; err?: string; draft?: string }> }) {
  const { id } = await params; const sp = await searchParams;
  const p = await one<Record<string, any>>("SELECT pi.*, pi.pi_date::text AS d, pi.sent_on::text AS so, pi.advance_date::text AS ad, pi.po_date::text AS pod, c.name AS client, c.id AS cid, c.gst_no AS cgst, c.address AS caddr, c.city AS ccity, c.state AS cstate, e.enquiry_type AS etype, (SELECT name FROM app_users u WHERE u.id=e.sales_manager_id) AS manager, (SELECT name FROM units n WHERE n.id=pi.unit_id) AS unit FROM proforma_invoices pi JOIN enquiries e ON e.id=pi.enquiry_id JOIN clients c ON c.id=e.client_id WHERE pi.id=$1", [parseInt(id, 10)]);
  if (!p) notFound();
  const lines = await query<{ description: string; qty: number; rate: number; per: string; hsn: string | null }>("SELECT description, qty, rate, per, hsn FROM pi_lines WHERE pi_id=$1 ORDER BY line_no", [p.id]);
  const cur = p.currency ?? "INR"; const m = (v: number) => `${cur} ${v.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  const today = new Date().toISOString().slice(0, 10);
  const bar = await piBarData(p.id);
  const versions = await query<{ id: number; revision: number; d: string; amount: number; revision_note: string | null; sent: boolean }>("SELECT id, revision, pi_date::text AS d, amount::float8 AS amount, revision_note, (sent_on IS NOT NULL OR sent_at IS NOT NULL) AS sent FROM proforma_invoices WHERE enquiry_id=$1 AND pi_no=$2 ORDER BY revision, id", [p.enquiry_id, p.pi_no]);
  const unsent = !p.so && !p.sent_at;
  // every field of the PI: what an uploaded paper said, else what the app holds
  const d = parse<Partial<PiFields>>(p.details_json), doc = parse<PiDocState>(p.doc_json);
  const others = (await sameNumber(p.pi_no ?? "")).filter((x) => x.clientId !== p.cid);
  const paid = await query<{ on: string | null; amount: number; mode: string | null; ref: string | null }>('SELECT paid_on::text AS "on", amount::float8 AS amount, COALESCE(pay_by, NULLIF(mode,\'Advance\')) AS mode, ref_no AS ref FROM payments WHERE enquiry_id=$1 AND reference=$2 ORDER BY paid_on, id', [p.enquiry_id, `Advance against PI ${p.pi_no ?? ""}`]);
  const mv = (v: number | null | undefined) => (v === null || v === undefined ? null : m(v));
  const sum = lines.reduce((a, l) => a + l.qty * l.rate, 0);
  const basic: number | null = d?.basic ?? (lines.length ? sum : null), grand: number | null = p.amount ?? d?.grand ?? null, other = d?.otherCharges ?? null;
  const tax = d?.gstAmount ?? (grand !== null && basic !== null ? Math.max(0, Math.round((grand - basic - (other ?? 0)) * 100) / 100) : null);
  const received: number | null = p.advance_received || null, balance = grand === null ? null : grand - (received ?? 0);
  const day = (v: string | null | undefined) => (v ? fmtDate(v) : null);
  const n2 = (v: number) => v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  // the rollers as they were read or typed (roller, work, size); an older PI has only the printed text
  const rolls = d?.lines && d.lines.length === lines.length && lines.length ? d.lines : null;
  const company = d?.company || p.bill_to_name || p.client, address = d?.address || doc?.address || p.caddr, gstNo = d?.gstNo || p.cgst;
  const bank: Field[] = d ? [["Bank name", d.bankName], ["Account no.", d.bankAccount], ["IFSC code", d.bankIfsc], ["Branch", d.bankBranch]] : [];
  // only what is filled in
  const more = ([["Version", p.revision > 0 ? `Revision ${p.revision}` : null], ["Client PO no.", p.po_ref], ["PO date", day(p.pod)], ["Type of work", (d?.work ?? p.etype) === "new_roll" ? "New roll" : "Job work"], ["Our unit", p.unit ?? d?.unit],
    ["Contact person (Attn)", p.attn], ["City", d?.city || p.ccity], ["State", d?.state || p.cstate], ["Sales manager", p.manager], ["Advance asked %", d?.advancePct], ["Advance asked", mv(p.advance_due)], ["Payment terms", d?.paymentTerms || p.terms], ["Delivery terms", d?.deliveryTerms], ["Remarks", d?.remarks],
    ...(d?.extra ?? []).map((x, i) => [x.label || `Field ${i + 1}`, x.value] as Field)] as Field[]).filter(([, v]) => v !== null && v !== undefined && v !== "");
  return (
    <>
      <div className="mb-1 text-[12px]"><Link href={`/enquiries/${p.enquiry_id}`} className="text-stone-600 hover:text-red-700">← {p.client}</Link></div>
      <PageHead title={`Proforma invoice ${p.pi_no ?? ""}${p.revision > 0 ? ` · Revision ${p.revision}` : ""}`} sub={`${p.client} · ${fmtDate(p.d)}${p.revision > 0 ? " · Revised PI" : ""}`}
        right={<div className="flex flex-wrap gap-2">{unsent ? <Link href={`/pi/new?enquiry=${p.enquiry_id}&edit=${p.id}`} title="Not sent yet: change anything in it, same number" className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-semibold hover:border-red-400">Edit PI</Link> : null}<Link href={`/pi/new?enquiry=${p.enquiry_id}&revise=${p.id}`} title="The sent PI stays as it was. This opens an exact copy to correct, and saves it as the next revision." className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700">Revise PI</Link><a href={`/api/doc/pi/${p.id}`} target="_blank" className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-semibold hover:border-red-400">Open PDF</a>{versions.length > 1 && unsent && !p.approved_at ? <RemovePi piId={p.id} label={p.revision > 0 ? `revision ${p.revision}` : "the original"} /> : null}</div>} />
      {sp.err && <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{sp.err}</div>}
      <LinkedDocs l={(await linkedFor([bar?.enquiryId])).get(bar?.enquiryId ?? 0)} className="mb-3" />
      {bar ? <PiActions d={bar} back={`/pi/${p.id}`} startDraft={sp.draft === "1"} /> : null}
      {sp.done && <div className="mb-3 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-[13px] font-medium text-emerald-900">Saved.</div>}
      {others.length ? <div className="mb-3 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-[13.5px] text-amber-950">The number <b>{p.pi_no}</b> is also on the PI of {others.map((x, i) => <span key={x.id}>{i ? ", " : ""}<b>{x.company}</b> (<Link href={`/pi/${x.id}`} className="underline">open</Link>)</span>)}.</div> : null}
      <div className="mb-3 overflow-hidden rounded-xl border-2 border-stone-300 bg-white text-[13.5px] text-stone-900">
        <div className="border-b border-stone-300 bg-stone-100 px-4 py-2 text-center text-[13px] font-bold uppercase tracking-widest text-stone-800">Proforma invoice</div>
        <div className="grid border-b border-stone-300 md:grid-cols-2">
          <div className="px-4 py-3 md:border-r md:border-stone-300"><div className="text-[17px] font-bold">{company}</div>{address ? <div className="mt-0.5">{address}</div> : null}{gstNo ? <div className="mt-0.5">GST {gstNo}</div> : null}</div>
          <div className="border-t border-stone-300 md:border-t-0"><SheetRow label="PI number" value={p.pi_no} /><SheetRow label="Date" value={day(p.d)} /><SheetRow label="Ref." value={d?.reference || (doc?.challan && doc.challan !== "NA" ? doc.challan : null)} /></div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead><tr><th className={`${th} w-12 pl-4`}>Sr</th><th className={th}>{rolls ? "Roller" : "Particulars"}</th>{rolls ? <><th className={th}>Type of work</th><th className={th}>Size (mm)</th></> : null}<th className={`${th} text-right`}>Qty</th><th className={`${th} text-right`}>Rate</th><th className={`${th} pr-4 text-right`}>Amount</th></tr></thead>
            <tbody>
              {lines.map((l, i) => { const r = rolls?.[i]; return (
                <tr key={i} className="border-b border-stone-200 align-top">
                  <td className="py-2.5 pl-4 pr-3 text-stone-600">{i + 1}</td>
                  <td className="whitespace-pre-line px-3 py-2.5 font-semibold">{r ? r.roller || l.description : l.description}{r?.coating ? <div className="font-normal text-stone-700">{r.coating}</div> : null}</td>
                  {rolls ? <><td className="px-3 py-2.5">{WORK_NAME[r?.work ?? ""] ?? ""}</td><td className="px-3 py-2.5 tabular-nums">{r?.dia && r.fl ? `${r.dia} × ${r.fl}` : ""}</td></> : null}
                  <td className="px-3 py-2.5 text-right tabular-nums">{l.qty}</td><td className="px-3 py-2.5 text-right tabular-nums">{n2(l.rate)}</td><td className="py-2.5 pl-3 pr-4 text-right font-semibold tabular-nums">{n2(l.qty * l.rate)}</td>
                </tr>); })}
              {!lines.length ? <tr><td colSpan={rolls ? 7 : 5} className="px-4 py-3 text-stone-600">The rollers were not recorded on this PI. Open the PDF to see them.</td></tr> : null}
            </tbody>
          </table>
        </div>
        <div className="grid border-t border-stone-300 md:grid-cols-2">
          <div className="order-2 self-start md:order-1">
            {bank.some(([, v]) => v) || doc?.bank ? <div className="border-t border-stone-200 px-4 py-2 text-[12px] font-bold uppercase tracking-wide text-stone-600 md:border-t-0">Bank details</div> : null}
            {bank.filter(([, v]) => v).map(([l, v]) => <SheetRow key={l} label={l} value={v} />)}
            {!d && doc?.bank ? <div className="whitespace-pre-line px-4 pb-3">{doc.bank}</div> : null}
          </div>
          <div className="order-1 md:order-2 md:border-l md:border-stone-300">
            <SheetRow label="Amount (before tax)" value={mv(basic)} />
            <SheetRow label={`${d?.taxType || doc?.tax || "GST"} ${p.gst_pct}%`} value={mv(tax)} />
            {other ? <SheetRow label="Other charges" value={mv(other)} /> : null}
            <SheetRow label="Total with tax" value={mv(grand)} strong />
            <SheetRow label="Payment received" value={received === null ? "Nothing recorded" : `${m(received)}${p.ad ? ` · ${day(p.ad)}` : ""}${p.advance_by ? ` · ${p.advance_by}` : ""}${p.advance_ref ? ` · Ref. ${p.advance_ref}` : ""}`} />
            <SheetRow label="Balance payment" value={mv(balance)} strong />
          </div>
        </div>
      </div>
      {more.length ? (
        <dl className="mb-4 grid gap-x-8 rounded-xl border border-stone-300 bg-white px-4 py-2 md:grid-cols-3">
          {more.map(([l, v]) => <div key={l} className="py-2"><dt className="text-[11px] font-bold uppercase tracking-wide text-stone-600">{l}</dt><dd className="whitespace-pre-line text-[14px] font-medium text-stone-900">{v}</dd></div>)}
        </dl>
      ) : null}
      <div className="grid gap-3">
        <form action={updatePi} className="rounded-xl border border-stone-300 bg-white p-4">
          <input type="hidden" name="id" value={p.id} /><input type="hidden" name="op" value="advance" /><input type="hidden" name="pi_no" value={p.pi_no ?? ""} />
          <h2 className="mb-2 text-[13px] font-bold uppercase tracking-wide text-stone-800">Add a payment received</h2>
          <p className="mb-2 text-[12px] text-stone-600">{balance === null ? "" : `Balance now: ${m(balance)}`}</p>
          {paid.length ? <ul className="mb-2 text-[13px] text-stone-800">{paid.map((x, i) => <li key={i}>{day(x.on)} · {m(x.amount)}{x.mode ? ` · ${x.mode}` : ""}{x.ref ? ` · Ref. ${x.ref}` : ""}</li>)}</ul> : null}
          <div className="flex flex-wrap items-end gap-2">
            <div><label className={lab}>Amount ({cur})</label><input name="advance_received" type="number" step="any" defaultValue={received ? "" : p.advance_due ?? ""} className={`${box} w-32`} /></div>
            <div><label className={lab}>On</label><input type="date" name="advance_date" defaultValue={today} className={box} /></div>
            <div><label className={lab}>Mode</label><select name="mode" className={box}><option>NEFT / RTGS</option><option>Cheque</option><option>UPI</option><option>Cash</option></select></div>
            <div><label className={lab}>Reference / UTR / cheque no.</label><input name="ref_no" className={`${box} w-52`} /></div>
            <button className="rounded-md bg-stone-900 px-3 py-1.5 text-[13px] font-semibold text-white">Save</button>
          </div>
        </form>
      </div>
      {versions.length > 1 && (
        <div className="mt-4 rounded-xl border border-stone-300 bg-white p-4 shadow-sm">
          <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-stone-600">All versions of {p.pi_no}</div>
          <table className="w-full text-[13.5px] text-stone-950"><tbody>
            {versions.map((v) => (
              <tr key={v.id} className={`border-t border-stone-200 first:border-0 ${v.id === p.id ? "bg-stone-50 font-semibold" : ""}`}>
                <td className="py-1.5 pr-3">{v.revision > 0 ? `Revision ${v.revision}` : "Original"}</td><td className="py-1.5 pr-3">{fmtDate(v.d)}</td><td className="py-1.5 pr-3">₹{Math.round(v.amount).toLocaleString("en-IN")}</td><td className="py-1.5 pr-3">{v.sent ? "Sent" : "Not sent"}</td><td className="py-1.5 pr-3 text-stone-700">{v.revision_note ?? ""}</td>
                <td className="py-1.5 text-right">{v.id === p.id ? <span className="text-stone-600">this one</span> : <Link href={`/pi/${v.id}`} className="underline hover:text-red-700">open</Link>}{v.revision > 0 ? <Link href={`/pi/${v.id}/changes`} className="ml-3 underline hover:text-red-700">what changed</Link> : null}</td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}
    </>
  );
}
