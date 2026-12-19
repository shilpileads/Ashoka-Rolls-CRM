"use client";
import { useEffect, useState } from "react";
import type { CheckResult } from "@/lib/poCheck";

const inr = (n: number | null | undefined) => (n == null ? "—" : Math.round(n).toLocaleString("en-IN"));
const BAD = "bg-red-100 font-semibold text-red-800";

/** The differences between the client's PO and our document. Runs the check the first time (the PO is read by Claude, about half a minute); later visits show the saved result. */
export function PoCheckPanel({ pos, against, initial, status0, note0 }: { pos: number[]; against: string; initial: CheckResult | null; status0: string | null; note0: string | null }) {
  const [res, setRes] = useState<CheckResult | null>(initial);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(!initial);
  const [status, setStatus] = useState(status0 ?? "");
  const [note, setNote] = useState(note0 ?? "");
  const [saved, setSaved] = useState("");

  async function run(force: boolean) {
    setBusy(true); setErr("");
    try {
      const r = await fetch("/api/po-check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "run", pos, against, force }) });
      const j = await r.json();
      if (j.ok) setRes(j.result); else setErr(j.error ?? "The check failed.");
    } catch { setErr("The check could not be completed. Try again."); }
    setBusy(false);
  }
  useEffect(() => { if (!initial) void run(false); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  async function saveStatus(s: string) {
    setStatus(s); setSaved("");
    const r = await fetch("/api/po-check", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "status", pos, against, status: s, note }) });
    setSaved(r.ok ? "Saved ✓" : "Not saved - reload the page");
  }

  if (busy && !res) return <div className="rounded-xl border border-stone-300 bg-white p-5 text-[14px] text-black">Reading the PO and comparing it with our document… this takes about half a minute the first time.</div>;
  if (!res) return <div className="rounded-xl border border-red-300 bg-red-50 p-5 text-[14px] text-black">{err || "No result."} <button className="ml-2 rounded border border-black px-2 py-0.5 font-semibold" onClick={() => void run(true)}>Try again</button></div>;

  const c = res.counts, total = c.lines + c.totals + c.terms + c.extras;
  return (
    <div className="space-y-4 text-black">
      <div className={`flex flex-wrap items-center gap-3 rounded-xl border-2 px-4 py-3 ${total ? "border-amber-500 bg-amber-50" : "border-emerald-600 bg-emerald-50"}`}>
        <span className="text-[16px] font-bold">{total ? `${total} thing${total === 1 ? "" : "s"} to look at` : "Everything matches"}{res.pos && res.pos.length > 1 ? ` · ${res.pos.length} POs added together` : ""}</span>
        <span className="text-[13px]">{c.lines} line{c.lines === 1 ? "" : "s"} · {c.totals} total{c.totals === 1 ? "" : "s"} · {c.terms} term{c.terms === 1 ? "" : "s"} · {c.extras} extra condition{c.extras === 1 ? "" : "s"} in the PO</span>
        <button onClick={() => void run(true)} disabled={busy} className="ml-auto rounded-lg border border-black bg-white px-3 py-1 text-[12px] font-semibold hover:bg-stone-100">{busy ? "Checking…" : "Check again"}</button>
      </div>
      {err ? <div className="text-[13px] font-semibold text-red-700">{err}</div> : null}

      <section className="rounded-xl border border-stone-300 bg-white p-4">
        <h2 className="mb-2 text-[12px] font-bold uppercase tracking-wider">Items</h2>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[13px]">
            <thead><tr className="border-b border-stone-300 text-left text-[11px] uppercase tracking-wide"><th className="py-1.5 pr-3">Item</th><th className="pr-3">Qty ours / PO</th><th className="pr-3">Rate ours / PO</th><th className="pr-3">Amount ours / PO</th><th>What differs</th></tr></thead>
            <tbody>
              {res.rows.map((r, i) => {
                const q = r.kind === "pair" && r.ours && r.po && r.ours.qty !== r.po.qty, rt = r.kind === "pair" && r.ours && r.po && Math.abs(r.ours.rate - r.po.rate) > Math.max(1, r.po.rate * 0.001), am = r.kind === "pair" && r.ours && r.po && Math.abs(r.ours.amount - r.po.amount) > Math.max(1, r.po.amount * 0.001);
                return (
                  <tr key={i} className={`border-b border-stone-200 align-top ${r.kind === "po_only" ? "bg-amber-50" : r.kind === "ours_only" ? "bg-stone-100" : ""}`}>
                    <td className="py-1.5 pr-3"><div>{r.ours?.desc ?? r.po?.desc}</div>{r.po && (r.kind !== "pair" || (r.ours && r.po.desc !== r.ours.desc)) ? <div className="text-[12px] text-stone-700">PO: {r.po.desc}</div> : null}{r.from && r.from.length ? <div className="text-[11px] font-semibold text-stone-700">from PO {r.from.join(" + ")}</div> : null}</td>
                    <td className={`pr-3 tabular-nums ${q ? BAD : ""}`}>{r.ours?.qty ?? "—"} / {r.po?.qty ?? "—"}</td>
                    <td className={`pr-3 tabular-nums ${rt ? BAD : ""}`}>{inr(r.ours?.rate)} / {inr(r.po?.rate)}</td>
                    <td className={`pr-3 tabular-nums ${am ? BAD : ""}`}>{inr(r.ours?.amount)} / {inr(r.po?.amount)}</td>
                    <td className={r.diffs.length ? "font-semibold text-red-800" : "text-emerald-800"}>{r.diffs.length ? r.diffs.join(" · ") : "Matches"}</td>
                  </tr>
                );
              })}
              {res.rows.length === 0 ? <tr><td colSpan={5} className="py-2 text-stone-700">No lines could be read.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-xl border border-stone-300 bg-white p-4">
        <h2 className="mb-2 text-[12px] font-bold uppercase tracking-wider">Totals</h2>
        <table className="w-full max-w-xl border-collapse text-[13px]">
          <thead><tr className="border-b border-stone-300 text-left text-[11px] uppercase tracking-wide"><th className="py-1.5">&nbsp;</th><th>Ours</th><th>PO</th></tr></thead>
          <tbody>{res.totals.map((t) => <tr key={t.label} className="border-b border-stone-200"><td className="py-1.5">{t.label}</td><td className="tabular-nums">{inr(t.ours)}</td><td className={`tabular-nums ${t.differs ? BAD : ""}`}>{inr(t.po)}</td></tr>)}</tbody>
        </table>
      </section>

      <section className="rounded-xl border border-stone-300 bg-white p-4">
        <h2 className="mb-2 text-[12px] font-bold uppercase tracking-wider">Terms</h2>
        {res.terms.length === 0 ? <div className="text-[13px] text-stone-700">No terms found.</div> : (
          <table className="w-full border-collapse text-[13px]">
            <thead><tr className="border-b border-stone-300 text-left text-[11px] uppercase tracking-wide"><th className="py-1.5 pr-3">Topic</th><th className="pr-3">Ours</th><th className="pr-3">PO</th><th>&nbsp;</th></tr></thead>
            <tbody>{res.terms.map((t, i) => (
              <tr key={i} className={`border-b border-stone-200 align-top ${t.status === "same" ? "" : t.status === "different" ? "bg-red-50" : "bg-amber-50"}`}>
                <td className="py-1.5 pr-3 font-medium">{t.topic}</td><td className="pr-3">{t.ours || "—"}</td><td className="pr-3">{t.po || "—"}</td>
                <td className="whitespace-nowrap font-semibold">{t.status === "same" ? <span className="text-emerald-800">Same</span> : t.status === "different" ? <span className="text-red-800">Different</span> : t.status === "po_only" ? <span className="text-amber-900">Only in PO</span> : <span className="text-stone-700">Only in ours</span>}</td>
              </tr>))}</tbody>
          </table>
        )}
      </section>

      <section className="rounded-xl border border-stone-300 bg-white p-4">
        <h2 className="mb-2 text-[12px] font-bold uppercase tracking-wider">Extra conditions the client added in the PO</h2>
        {res.extras.length ? <ul className="list-disc space-y-1 pl-5 text-[13.5px]">{res.extras.map((x, i) => <li key={i}>{x}</li>)}</ul> : <div className="text-[13px] text-stone-700">None found.</div>}
        {res.notes ? <div className="mt-3 rounded-lg bg-stone-100 px-3 py-2 text-[12.5px]">Note from the reading: {res.notes}</div> : null}
      </section>

      <section className="rounded-xl border border-stone-300 bg-white p-4">
        <h2 className="mb-2 text-[12px] font-bold uppercase tracking-wider">Your decision</h2>
        <div className="flex flex-wrap items-center gap-2">
          {([["ok", "Checked: all fine"], ["accepted", "Differences accepted"], ["followup", "Needs follow-up with client"]] as [string, string][]).map(([k, l]) => (
            <button key={k} onClick={() => void saveStatus(k)} className={`rounded-full border px-3 py-1 text-[12.5px] font-semibold ${status === k ? "border-black bg-black text-white" : "border-stone-400 hover:bg-stone-100"}`}>{l}</button>
          ))}
          <span className="text-[12px] font-semibold text-emerald-800">{saved}</span>
        </div>
        <textarea value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => status && void saveStatus(status)} rows={2} placeholder="Note (optional): what was agreed or asked" className="mt-3 w-full rounded-lg border border-stone-400 p-2 text-[13px]" />
      </section>
      <div className="text-[11px] text-stone-600">Read by Claude from the PO file; numbers are compared by the app. Check anything important against the PO itself on the left.</div>
    </div>
  );
}
