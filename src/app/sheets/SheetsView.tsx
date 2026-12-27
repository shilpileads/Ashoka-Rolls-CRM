"use client";
import Link from "next/link";
import { useMemo, useState } from "react";

export interface SheetRow {
  id: number; enq: number; roll: number | null; kind: string; total: number | null; d: string; company: string;
  roller: string | null; dia: number | null; fl: number | null; coating: string | null;
  qid: number | null; qno: string | null; qrev: number | null; status: "pending" | "manager" | "client";
}
const ST = {
  pending: { label: "Pending approval", cls: "bg-amber-100 text-amber-900" },
  manager: { label: "Quotation with manager", cls: "bg-sky-100 text-sky-900" },
  client: { label: "Quotation sent to client", cls: "bg-emerald-100 text-emerald-900" },
} as const;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const monthOf = (d: string) => d.slice(0, 7);
const monthLabel = (m: string) => `${MON[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}`;
const dateLabel = (d: string) => `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const inr = (n: number | null) => (n == null ? "NA" : "Rs " + Math.round(n).toLocaleString("en-IN"));
const size = (r: SheetRow) => (r.dia && r.fl ? ` ${Math.round(r.dia)} x ${Math.round(r.fl)}` : "");

export default function SheetsView({ rows }: { rows: SheetRow[] }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [month, setMonth] = useState("");
  const [roller, setRoller] = useState("");
  const [kind, setKind] = useState("");
  const companies = useMemo(() => [...new Set(rows.map((r) => r.company))].sort((a, b) => a.localeCompare(b)), [rows]);
  const months = useMemo(() => [...new Set(rows.map((r) => monthOf(r.d)))].sort().reverse(), [rows]);
  const rollers = useMemo(() => [...new Set(rows.map((r) => r.roller).filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b)), [rows]);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = rows.filter((r) =>
    words.every((w) => r.company.toLowerCase().includes(w)) && (!status || r.status === status) && (!month || monthOf(r.d) === month) && (!roller || r.roller === roller) && (!kind || r.kind === kind));
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  const pending = shown.filter((r) => r.status === "pending");   // waiting for approval: kept on top until approved, then they join their company's list below
  const filed = shown.filter((r) => r.status !== "pending");
  const box = "w-full rounded-xl border border-stone-300 bg-white px-3 py-2.5 text-[15px]";
  return (
    <div className="space-y-3">
      <div className="rounded-2xl border border-stone-200 bg-white p-3 shadow-sm">
        <input list="sheet-companies" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a company name" autoComplete="off" className={box + " text-base font-medium"} />
        <datalist id="sheet-companies">{companies.map((c) => <option key={c} value={c} />)}</datalist>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {([["", `All (${rows.length - count("pending")})`], ["manager", `With manager (${count("manager")})`], ["client", `Sent to client (${count("client")})`]] as const).map(([v, l]) => (
            <button key={v} type="button" onClick={() => setStatus(v)} className={"rounded-full border px-3 py-1.5 text-[13px] font-medium " + (status === v ? "border-stone-800 bg-stone-800 text-white" : "border-stone-300 bg-white text-stone-700")}>{l}</button>
          ))}
        </div>
        <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
          <select value={month} onChange={(e) => setMonth(e.target.value)} className={box}><option value="">Any month</option>{months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</select>
          <select value={roller} onChange={(e) => setRoller(e.target.value)} className={box}><option value="">Any roller type</option>{rollers.map((x) => <option key={x} value={x}>{x}</option>)}</select>
          <select value={kind} onChange={(e) => setKind(e.target.value)} className={box}><option value="">New roller and job work</option><option value="new_roll">New roller</option><option value="job_work">Job work</option></select>
        </div>
      </div>
      {count("pending") > 0 && (
        <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-3">
          <div className="mb-2 flex items-center gap-2 text-[15px] font-bold text-amber-900"><span className="rounded-full bg-amber-500 px-2 py-0.5 text-[13px] text-white">{count("pending")}</span> Waiting for your approval</div>
          {pending.length ? <div className="space-y-2">{pending.map((r) => <Card key={r.id} r={r} />)}</div> : <div className="text-[13px] text-amber-900">None of the waiting sheets match this search.</div>}
          <div className="mt-2 text-[12px] text-amber-900/80">Once approved, a sheet moves down into its company's list.</div>
        </div>
      )}
      <div className="text-[13px] text-stone-500">{filed.length} costing sheet{filed.length === 1 ? "" : "s"}{words.length || status || month || roller || kind ? " shown" : ""}, newest first</div>
      <div className="space-y-2">
        {filed.map((r) => <Card key={r.id} r={r} />)}
        {!filed.length ? <div className="rounded-2xl border border-dashed border-stone-300 p-6 text-center text-stone-500">No costing sheets match.</div> : null}
      </div>
    </div>
  );
}

function Card({ r }: { r: SheetRow }) {
  return (
    <div>
      {[r].map((r) => (
          <div key={r.id} className="rounded-2xl border border-stone-200 bg-white p-3.5 shadow-sm">
            <Link href={`/enquiries/${r.enq}/costing${r.roll ? `?roll=${r.roll}&view=clean` : ""}`} className="block">
              <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                <div className="min-w-0">
                  <div className="text-[16px] font-semibold leading-tight text-stone-900">{r.company}</div>
                  <div className="mt-0.5 text-[14px] text-stone-700">{(r.roller || "Roller") + size(r)}{r.coating ? ` · ${r.coating}` : ""}</div>
                  <div className="mt-0.5 text-[13px] text-stone-500">{dateLabel(r.d)} · {r.kind === "job_work" ? "Job work" : "New roller"}</div>
                </div>
                <div className="text-right">
                  <div className="text-[16px] font-semibold text-stone-900">{inr(r.total)}</div>
                  <div className="text-[11px] text-stone-500">one roller</div>
                </div>
              </div>
            </Link>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span className={"rounded-full px-2.5 py-1 text-[12px] font-semibold " + ST[r.status].cls}>{ST[r.status].label}</span>
              <Link href={`/enquiries/${r.enq}/costing${r.roll ? `?roll=${r.roll}&view=clean` : ""}`} className="rounded-full border border-stone-300 px-3 py-1 text-[12.5px] font-medium text-stone-800">Open costing sheet</Link>
              {r.qid ? <Link href={`/quotes/${r.qid}`} className="rounded-full border border-stone-300 px-3 py-1 text-[12.5px] font-medium text-stone-800">Quotation {r.qno}{r.qrev ? ` rev ${r.qrev}` : ""}</Link> : null}
              <Link href={`/enquiries/${r.enq}`} className="rounded-full border border-stone-300 px-3 py-1 text-[12.5px] font-medium text-stone-800">Enquiry</Link>
            </div>
          </div>
      ))}
    </div>
  );
}
