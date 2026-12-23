import Link from "@/components/NoPrefetchLink";
import { query } from "@/lib/db";
import { PageHead, fmtDate } from "@/components/ui";
import { setJobCardNo, setPartyCode } from "@/lib/jobworkActions";
import { ensureRollerNotes } from "@/lib/jobworkNotes";
import RollerReady from "@/components/RollerReady";
import LinkedDocs from "@/components/LinkedDocs";
import { linkedFor } from "@/lib/linked";
import { docHref } from "@/lib/files";
import PeriodSelect from "@/components/PeriodSelect";
import { companies, healthOf, HEALTH_LABEL, daysSince } from "@/lib/metrics";
import { inrShort } from "@/lib/estimate";
import { resolvePeriod } from "@/lib/period";

export const dynamic = "force-dynamic";
type SP = Promise<Record<string, string | undefined>>;
const short = (d: string | null) => (d ? fmtDate(d).replace(/ 20(\d\d)$/, " ’$1") : "—");

interface R {
  jc_id: number; jc_no: string | null; challan_in_no: string | null; received: string | null; po_ref: string | null; roller_id: number; roller_job_no: string | null;
  roll_name: string | null; job_work: string | null; initial_dia: number | null; finish_dia: number | null; face_len: number | null; qty_in: number;
  camber: string | null; hardness: string | null; thickness: string | null; rubber_type: string | null; journal_repair: string | null; remark: string | null;
  ready: boolean; ready_on: string | null; note: string | null; note_by: string | null; note_at: string | null;
  unit: string | null; enquiry_id: number | null; file_url: string | null; vehicle_no: string | null; transporter: string | null; eway_no: string | null; return_by: string | null; declared_value: number | null; extra_json: string | null; jc_remarks: string | null; po_no: string | null; out: number; out_list: { id: number; no: string; date: string | null; qty: number; inv: string | null; inv_id: number | null }[] | null; days: number | null;
}

export default async function JobworkCompany({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const { id } = await params; const sp = await searchParams;
  const cid = parseInt(id, 10) || 0; const party = sp.party ?? "";
  const show = sp.show === "all" ? "all" : sp.show === "out" ? "out" : "pending";
  const unit = ["Ahmedabad", "Ghaziabad"].includes(sp.unit ?? "") ? sp.unit! : "";
  const months = (sp.months ?? "").split(",").filter((x) => /^\d{4}-\d{2}$/.test(x));
  const period = resolvePeriod(months.length ? "ms" : sp.period ?? "all", new Date(), { from: sp.pf, to: sp.pt, months });
  const co = cid ? (await query<{ name: string; in_tally: boolean; party_code: string | null; jw_remark: string | null }>("SELECT name, in_tally, party_code, jw_remark FROM clients WHERE id=$1", [cid]))[0] : null;
  const name = co?.name ?? party;
  const prof = cid ? (await companies({ mode: "all", location: [], market: [], industry: [], type: ["jobwork"], jw: [], manager: [], bucket: [], client: [String(cid)] }))[0] : undefined;   // this page is about job work: the boxes count job work only
  const ind = cid ? (await query<{ industry: string | null; serviced_from: string | null; city: string | null; state: string | null }>("SELECT industry, serviced_from, city, state FROM clients WHERE id=$1", [cid]))[0] : undefined;

  await ensureRollerNotes();
  const rows = await query<R>(
    `SELECT jc.enquiry_id, jc.file_url, jc.vehicle_no, jc.transporter, jc.eway_no, jc.return_by::text AS return_by, jc.declared_value, jc.extra_json, jc.remarks AS jc_remarks, (SELECT po_no FROM purchase_orders o WHERE o.id=jc.po_id) AS po_no, jc.unit, jc.id AS jc_id, jc.job_no AS jc_no, jc.challan_in_no, jc.challan_in_date::text AS received, jc.po_ref, ro.id AS roller_id, ro.roller_job_no, ro.roll_name, ro.job_work,
            ro.initial_dia, ro.finish_dia, ro.face_len, ro.qty_in, ro.camber, ro.hardness, ro.thickness, ro.rubber_type, ro.journal_repair, ro.remark, ro.ready, ro.ready_on::text AS ready_on, ro.note, ro.note_by, ro.note_at::text AS note_at,
            COALESCE((SELECT sum(l.qty_out) FROM jw_dispatch_lines l WHERE l.roller_id=ro.id),0)::int AS out,
            (SELECT json_agg(json_build_object('id', d.id, 'no', d.challan_out_no, 'date', d.out_date::text, 'qty', l.qty_out, 'inv', d.invoice_no, 'inv_id', d.invoice_id) ORDER BY d.out_date) FROM jw_dispatch_lines l JOIN jw_dispatches d ON d.id=l.dispatch_id WHERE l.roller_id=ro.id) AS out_list,
            (current_date - COALESCE(ro.in_date, jc.challan_in_date))::int AS days
     FROM jobcard_rollers ro JOIN jobcards jc ON jc.id=ro.jobcard_id
     WHERE ${cid ? "jc.client_id=$1" : "jc.client_id IS NULL AND jc.party_name=$1"} AND ($2='' OR jc.unit=$2) AND ($3::date IS NULL OR COALESCE(ro.in_date, jc.challan_in_date) >= $3::date) AND ($4::date IS NULL OR COALESCE(ro.in_date, jc.challan_in_date) <= $4::date) AND ($5::text[] IS NULL OR to_char(COALESCE(ro.in_date, jc.challan_in_date),'YYYY-MM') = ANY($5::text[])) ORDER BY jc.challan_in_date NULLS LAST, jc.id, ro.line_no`, [cid || party, unit, period.from, period.to, months.length ? months : null]);

  const links = await linkedFor(rows.map((r) => r.enquiry_id));
  const cards = new Map<number, { jc: R; rows: R[] }>();
  for (const r of rows) { const c = cards.get(r.jc_id) ?? { jc: r, rows: [] }; c.rows.push(r); cards.set(r.jc_id, c); }
  const list = [...cards.values()].map((c) => ({ ...c, qin: c.rows.reduce((a, r) => a + r.qty_in, 0), qout: c.rows.reduce((a, r) => a + r.out, 0) }));
  const tot = list.reduce((a, c) => ({ qin: a.qin + c.qin, qout: a.qout + c.qout }), { qin: 0, qout: 0 });
  const pendingRows = rows.filter((r) => r.qty_in > r.out);
  const oldest = pendingRows.map((r) => r.days ?? 0).sort((a, b) => b - a)[0];
  const shown = show === "all" ? list : show === "out" ? list.filter((c) => c.qout > 0) : list.filter((c) => c.qin > c.qout);
  const pkeys: Record<string, string> = { ...(months.length ? { months: months.join(",") } : sp.period ? { period: sp.period } : {}), ...(sp.pf ? { pf: sp.pf } : {}), ...(sp.pt ? { pt: sp.pt } : {}) };
  const qs = (o: Record<string, string>) => `/jobwork/${cid}?${new URLSearchParams(Object.fromEntries(Object.entries({ ...(party ? { party } : {}), ...(unit ? { unit } : {}), show, ...pkeys, ...o }).filter(([, v]) => v !== ""))).toString()}`;
  const chip = (on: boolean) => `rounded-full border px-3 py-1 text-[13px] font-medium ${on ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white text-stone-800 hover:border-stone-600"}`;
  const waitTxt = (d: number | null | undefined) => { if (d == null) return "—"; if (d < 30) return `${d} d`; const m = Math.floor(d / 30.4); const age = m >= 12 ? `${Math.floor(m / 12)} yr${m % 12 ? ` ${m % 12} mo` : ""}` : `${m} mo`; return `${age} · ${d} d`; };
  const size = (r: R) => [r.initial_dia ? `${r.initial_dia}` : null, r.finish_dia ? `→ ${r.finish_dia}` : null].filter(Boolean).join(" ") + (r.face_len ? ` × ${r.face_len}` : "");

  return (
    <>
      <div className="mb-1 text-[12px]"><Link href="/jobwork" className="text-stone-600 hover:text-red-700">← Jobwork</Link></div>
      <PageHead title={name || "Company"} sub={co ? [co.in_tally ? "Client" : "Lead", [...new Set(rows.map((x) => x.unit).filter(Boolean))].join(" + ")].filter(Boolean).join(" · ") : `Not matched to a company in the app${rows[0]?.unit ? ` · ${rows[0].unit}` : ""}`}
        right={cid ? <Link href={`/clients/${cid}`} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-50">Open company</Link> : undefined} />
      {prof && (
        <div className="mb-3 grid grid-cols-2 divide-stone-100 overflow-hidden rounded-xl border border-stone-200 bg-white sm:grid-cols-3 lg:grid-cols-5 lg:divide-x">
          {[
            { l: "Industry", v: ind?.industry ?? "—" },
            { l: "Sales manager", v: prof.managers ?? "—" },
            { l: "Open job work enquiries", v: String(prof.open_enq) },
            { l: "Job work orders · 12 months", v: `${prof.orders_12m}${prof.value_12m ? ` · ${inrShort(prof.value_12m)}` : ""}` },
            { l: "Last job work order", v: prof.last_order ? `${fmtDate(prof.last_order)} · ${daysSince(prof.last_order)} d ago` : "—" },
          ].map((m) => (
            <div key={m.l} className="px-4 py-2"><div className="text-[10px] font-bold uppercase tracking-wider text-stone-400">{m.l}</div><div className="truncate text-[13px] font-semibold text-stone-900" title={m.v}>{m.v}</div></div>
          ))}
        </div>
      )}
      {cid ? (
        <form action={setPartyCode} className="mb-3 flex items-center gap-2 text-[13px]">
          <input type="hidden" name="client_id" value={cid} />
          <label className="text-[11px] font-bold uppercase tracking-wide text-stone-600">Party code</label>
          <input name="party_code" defaultValue={co?.party_code ?? ""} placeholder="e.g. 082" className="w-24 rounded-md border border-stone-300 bg-white px-2 py-1" />
          <button className="rounded-md border border-stone-300 bg-white px-2.5 py-1 font-semibold hover:border-stone-600">Save</button>
          {co?.jw_remark && <span className="rounded bg-stone-200 px-2 py-0.5 text-[11px] font-bold text-stone-700">{co.jw_remark}</span>}
          {sp.err && <span className="text-red-700">{sp.err}</span>}
        </form>
      ) : null}
      {(sp.saved || sp.sent) && <div className="mb-3 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-[13px] font-medium text-emerald-900">{sp.saved ? `Saved. Job card ${sp.saved} is added and its rollers show as pending.` : `Dispatched ${sp.sent} roller(s) on challan ${sp.challan}.`}</div>}
      <div className="mb-3 flex flex-wrap items-center gap-3">
        {(() => {
          const presets: [string, string][] = [["all", "All time"], ["m0", "This month"], ["m1", "Last month"], ["d30", "Last 30 days"], ["d90", "Last 90 days"], ["fy0", "This FY"]];
          const base = { ...(party ? { party } : {}), ...(unit ? { unit } : {}), show };
          const hrefs = Object.fromEntries(presets.map(([k]) => [k, `/jobwork/${cid}?${new URLSearchParams({ ...base, period: k }).toString()}`]));
          const now = new Date();
          const monthList = Array.from({ length: 72 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - i, 1); return { v: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, l: d.toLocaleDateString("en-GB", { month: "short", year: "numeric" }) }; });
          return <PeriodSelect path={`/jobwork/${cid}`} label={period.label} presets={presets} hrefs={hrefs} hidden={Object.entries(base)} months={months} monthList={monthList} pf={sp.pf ?? ""} pt={sp.pt ?? ""} />;
        })()}
        <span className="text-[12px] text-stone-500">by the date the rollers came in</span>
      </div>
      <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[{ l: "Rollers in", v: tot.qin, to: "all" }, { l: "Out", v: tot.qout, to: "out" }, { l: "Pending", v: tot.qin - tot.qout, t: "text-red-700", to: "pending" }, { l: "Oldest waiting", v: oldest != null ? waitTxt(oldest) : "—", t: "text-amber-700", to: "pending" }].map((x) => (
          <Link key={x.l} href={qs({ show: x.to })} className="rounded-xl border border-stone-300 bg-white px-4 py-2.5 hover:border-red-400">
            <div className="text-[11px] font-bold uppercase tracking-wide text-stone-600">{x.l}</div>
            <div className={`text-2xl font-semibold tabular-nums ${x.t ?? "text-stone-900"}`}>{x.v}</div>
          </Link>
        ))}
      </div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Link href={qs({ show: "pending" })} className={chip(show === "pending")}>Pending rollers</Link>
        <Link href={qs({ show: "out" })} className={chip(show === "out")}>Sent out</Link>
        <Link href={qs({ show: "all" })} className={chip(show === "all")}>All challans</Link>
        {unit && <span className="rounded-full bg-stone-200 px-2.5 py-1 text-[12px] font-semibold text-stone-700">{unit} only</span>}
        <span className="ml-auto flex gap-2">
          <Link href={cid ? `/desk/challan/new?company=${cid}` : "/desk/challan/new"} className="rounded-md bg-red-600 px-3 py-1 text-[13px] font-semibold text-white hover:bg-red-700">+ Receive rollers (challan)</Link>
          {cid ? <Link href={`/jobwork/dispatch?client=${cid}`} className="rounded-md border border-stone-300 bg-white px-3 py-1 text-[13px] font-semibold hover:border-stone-600">Dispatch</Link> : null}
        </span>
      </div>

      <div className="space-y-1.5">
        {shown.map((c) => {
          const pend = c.qin - c.qout;
          return (
            <details key={c.jc.jc_id} className="rounded-lg border border-stone-200 bg-white" open={sp.open === String(c.jc.jc_id) || (show === "pending" && pend > 0 && shown.length <= 6)}>
              <summary className="grid cursor-pointer list-none grid-cols-3 items-center gap-x-3 gap-y-2 px-3 py-2 sm:grid-cols-4 xl:grid-cols-[16px_170px_minmax(0,1fr)_96px_120px_64px_64px_104px_130px] text-[13px] [&::-webkit-details-marker]:hidden">
                <span className="hidden text-stone-400 xl:inline">▸</span>
                <span className="truncate text-stone-600"><span className="text-[11px] uppercase tracking-wide text-stone-400">Client challan</span><br />{c.jc.challan_in_no ? <Link href={`/jobwork?q=${encodeURIComponent(c.jc.challan_in_no)}`} className="font-semibold text-stone-950 hover:text-red-700 hover:underline">{c.jc.challan_in_no}</Link> : <span className="font-semibold text-stone-400">not recorded</span>}</span>
                <span className="min-w-0 truncate text-stone-600"><span className="text-[11px] uppercase tracking-wide text-stone-400">Our job no.</span><br />{(() => { const jobs = [...new Set(c.rows.map((x) => x.roller_job_no).filter(Boolean))] as string[]; return jobs.length ? <>{jobs.slice(0, 7).map((j, i) => <span key={j}>{i ? ", " : ""}<Link href={`/jobwork?q=${encodeURIComponent(j)}`} className="font-semibold text-stone-950 hover:text-red-700 hover:underline">{j}</Link></span>)}{jobs.length > 7 ? ` +${jobs.length - 7}` : ""}</> : <span className="font-semibold text-stone-400">not recorded</span>; })()}{c.jc.jc_no ? <span className="ml-3 text-stone-500">Job card {c.jc.jc_no}</span> : null}{c.jc.po_ref || c.jc.po_no ? <span className="ml-3 text-stone-500">PO / job order {c.jc.po_ref || c.jc.po_no}</span> : null}{(() => { const q = c.jc.enquiry_id ? links.get(c.jc.enquiry_id)?.quote : null; return q ? <span className="ml-3 text-stone-500">Quotation <Link href={`/quotes/${q.id}`} className="font-semibold text-stone-950 hover:text-red-700 hover:underline">{q.no}</Link></span> : null; })()}</span>
                <span className="text-stone-600"><span className="text-[11px] uppercase tracking-wide text-stone-400">Unit</span><br />{c.jc.unit ?? "—"}</span>
                <span className="text-stone-600"><span className="text-[11px] uppercase tracking-wide text-stone-400">Came in</span><br />{short(c.jc.received)}</span>
                <Link href={qs({ show: "all", open: String(c.jc.jc_id) })} className="text-right tabular-nums hover:underline"><span className="text-[11px] uppercase tracking-wide text-stone-400">In</span><br /><b>{c.qin}</b></Link>
                <Link href={qs({ show: "out", open: String(c.jc.jc_id) })} className="text-right tabular-nums hover:underline"><span className="text-[11px] uppercase tracking-wide text-stone-400">Out</span><br /><b>{c.qout}</b></Link>
                <Link href={qs({ show: pend ? "pending" : "all", open: String(c.jc.jc_id) })} className="text-right tabular-nums hover:underline"><span className="text-[11px] uppercase tracking-wide text-stone-400">Pending</span><br /><b className={pend ? "text-red-700" : "text-emerald-700"}>{pend ? pend : "done"}</b></Link>
                <span className={`text-right tabular-nums ${pend > 0 && c.jc.days != null && c.jc.days > 60 ? "font-semibold text-red-700" : "text-stone-600"}`}><span className="text-[11px] font-normal uppercase tracking-wide text-stone-400">Waiting</span><br />{pend > 0 ? waitTxt(c.jc.days) : "—"}</span>
              </summary>
              <div className="space-y-2 border-t border-stone-100 px-3 py-2">
                {(() => {
                  const j = c.jc, f = docHref(j.file_url);
                  let extra: { label: string; value: string }[] = []; try { extra = JSON.parse(j.extra_json ?? "[]"); } catch { /* none */ }
                  const facts = [j.po_ref || j.po_no ? `PO / job order: ${j.po_ref || j.po_no}` : "", j.vehicle_no ? `Vehicle: ${j.vehicle_no}` : "", j.transporter ? `Transporter: ${j.transporter}` : "", j.eway_no ? `E-way bill: ${j.eway_no}` : "", j.return_by ? `Return by: ${short(j.return_by)}` : "", j.declared_value ? `Value: ₹${Math.round(j.declared_value).toLocaleString("en-IN")}` : "", j.jc_remarks ? `Remarks: ${j.jc_remarks}` : "", ...extra.map((x) => `${x.label}: ${x.value}`)].filter(Boolean);
                  return (
                    <>
                      <div className="flex flex-wrap items-center gap-2 text-[12.5px] font-semibold">
                        {f ? <><a href={f} target="_blank" className="rounded-md border border-stone-300 bg-white px-2.5 py-1 hover:border-red-400">View challan</a><a href={`${f}&dl=1`} className="rounded-md border border-stone-300 bg-white px-2.5 py-1 hover:border-red-400">Download challan</a></> : <Link href={`/desk/challan/new?jobcard=${j.jc_id}`} className="rounded-md bg-red-600 px-2.5 py-1 text-white hover:bg-red-700">Upload challan copy</Link>}
                      </div>
                      {cid ? (
                        <form action={setJobCardNo} className="flex flex-wrap items-center gap-2 text-[12.5px]">
                          <input type="hidden" name="client_id" value={cid} /><input type="hidden" name="jobcard_id" value={j.jc_id} />
                          <label className="font-semibold text-stone-700" htmlFor={`jobno-${j.jc_id}`}>Job card no. (factory)</label>
                          <input id={`jobno-${j.jc_id}`} name="job_no" defaultValue={j.jc_no ?? ""} className="w-44 rounded-md border border-stone-300 bg-white px-2 py-1" />
                          <button className="rounded-md border border-stone-300 bg-white px-2.5 py-1 font-semibold hover:border-stone-600">Save</button>
                        </form>
                      ) : null}
                      {j.enquiry_id ? <LinkedDocs l={links.get(j.enquiry_id)} /> : <div className="text-[12.5px] text-stone-500">Not linked to an enquiry yet.</div>}
                      {facts.length ? <div className="grid gap-x-8 gap-y-1 text-[12.5px] text-stone-800 md:grid-cols-3">{facts.map((x) => <div key={x}>{x}</div>)}</div> : null}
                    </>
                  );
                })()}
              </div>
              <div className="overflow-x-auto border-t border-stone-100">
                <table className="w-full text-[12.5px]">
                  <thead className="bg-stone-50 text-[10px] uppercase tracking-wider text-stone-600">
                    <tr><th className="px-3 py-1.5 text-left">Roller</th><th className="px-2 text-left">Our job no.</th><th className="px-2 text-left">Work</th><th className="px-2 text-left">Size (dia × length)</th><th className="px-2 text-right">In</th><th className="px-2 text-right">Out</th><th className="px-2 text-left">Spec</th><th className="px-2 text-left">Went out on</th><th className="px-2 text-left">Status</th><th className="px-2 text-left">Ready · note</th></tr>
                  </thead>
                  <tbody>
                    {c.rows.map((r) => {
                      const pending = r.qty_in - r.out;
                      return (
                        <tr key={r.roller_id} className="border-t border-stone-100 align-top">
                          <td className="px-3 py-1.5 font-medium text-stone-900">{r.roll_name || "—"}{r.remark ? <div className="text-[11px] font-normal text-stone-500">{r.remark}</div> : null}</td>
                          <td className="px-2 py-1.5 text-stone-700">{r.roller_job_no ? <Link href={`/jobwork?q=${encodeURIComponent(r.roller_job_no)}`} className="hover:text-red-700 hover:underline">{r.roller_job_no}</Link> : "—"}</td>
                          <td className="px-2 py-1.5">{r.job_work || "—"}</td>
                          <td className="whitespace-nowrap px-2 py-1.5">{size(r) || "—"}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums">{r.qty_in}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums">{r.out}</td>
                          <td className="px-2 py-1.5 text-stone-600">{[r.camber && `camber ${r.camber}`, r.hardness && r.hardness !== "-" ? r.hardness : null, r.thickness && r.thickness !== "-" ? `${r.thickness} thk` : null, r.rubber_type].filter(Boolean).join(" · ") || "—"}</td>
                          <td className="px-2 py-1.5 text-stone-700">{(r.out_list ?? []).map((o, i) => <div key={i}><Link href={`/jobwork?q=${encodeURIComponent(o.no)}`} className="hover:text-red-700 hover:underline">{o.no}</Link> · {short(o.date)} · {o.inv_id ? <Link href={`/invoices/${o.inv_id}`} className="text-emerald-700 hover:underline">inv {o.inv}</Link> : o.inv ? `inv ${o.inv}` : <Link href={`/invoices/new?dispatch=${o.id}`} className="text-red-700 hover:underline">make invoice</Link>}</div>)}{!r.out_list && <span className="text-stone-400">—</span>}</td>
                          <td className="px-2 py-1.5"><span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${pending > 0 ? (r.out > 0 ? "bg-amber-100 text-amber-900" : "bg-red-100 text-red-800") : "bg-emerald-100 text-emerald-800"}`}>{pending > 0 ? (r.out > 0 ? `partly out · ${pending} left` : `inside${r.days != null ? ` · ${waitTxt(r.days)}` : ""}`) : "dispatched"}</span></td>
                          <td className="px-2 py-1.5"><RollerReady id={r.roller_id} ready={r.ready} readyOn={r.ready_on} note={r.note ?? ""} noteBy={r.note_by} noteAt={r.note_at} inside={pending > 0} /></td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="border-t-2 border-stone-200 bg-stone-50 text-[12.5px] font-bold">
                    <tr><td className="px-3 py-1.5" colSpan={4}>This challan</td><td className="px-2 py-1.5 text-right tabular-nums">{c.qin}</td><td className="px-2 py-1.5 text-right tabular-nums">{c.qout}</td><td colSpan={4} className="px-2 py-1.5 text-right text-red-700">{c.qin - c.qout} pending</td></tr>
                  </tfoot>
                </table>
              </div>
            </details>
          );
        })}
        {shown.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-6 rounded-lg border-2 border-stone-300 bg-stone-50 px-3 py-2 text-[13px] font-bold">
            <span>Total of the {shown.length} challans above</span>
            <span className="ml-auto flex gap-6 tabular-nums"><span>{shown.reduce((a, c) => a + c.qin, 0)} in</span><span>{shown.reduce((a, c) => a + c.qout, 0)} out</span><span className="text-red-700">{shown.reduce((a, c) => a + c.qin - c.qout, 0)} pending</span></span>
          </div>
        )}
        {shown.length === 0 && <div className="rounded-lg border border-dashed border-stone-300 p-6 text-center text-[13px] text-stone-600">No pending rollers. Choose “All challans” to see everything.</div>}
      </div>
    </>
  );
}
