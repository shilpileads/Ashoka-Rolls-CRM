"use client";
import { useState } from "react";
import Link from "next/link";
import type { Ask } from "@/lib/asks";
import { askKey } from "@/lib/askKey";

const INDUSTRIES = ["Paper & Board", "Printing & Publishing", "Packaging", "Textiles", "Steel & Metals", "OEM / Machinery", "Plastics, Rubber & Chemicals", "Other"];

const WHAT = (a: Ask) =>
  a.kind === "reply" ? "Client wrote, we have not replied"
  : a.kind === "quote" ? "No quotation sent yet"
  : a.kind === "manager" ? `Sales manager missing (${a.n} open enquir${a.n === 1 ? "y" : "ies"})`
  : "Industry missing";

function Row({ a, managers, onCount }: { a: Ask; managers: { id: number; name: string }[]; onCount: (d: number) => void }) {
  const [val, setVal] = useState(a.kind === "industry" ? a.suggestion ?? "" : "");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);       // industry / manager answered: the row stays, dimmed, so nothing below jumps
  const [removed, setRemoved] = useState(false);   // the × was pressed: the row stays, struck through, with Undo
  const key = a.key ?? askKey({ kind: a.kind, client_id: a.client_id, enquiry_id: "enquiry_id" in a ? a.enquiry_id : undefined });
  const post = async (url: string, body: unknown) => {
    setBusy(true);
    try { const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); if (r.ok) { setSaved(true); onCount(-1); } else window.alert("Could not save. Reload and try again."); }
    catch { window.alert("Could not save. Reload and try again."); }
    setBusy(false);
  };
  /** the × works at once on screen (the row is struck through where it is, nothing moves), the save happens behind it; Undo puts it back */
  const toggleRemove = async (remove: boolean) => {
    setRemoved(remove); onCount(remove ? -1 : 1);
    try { const r = await fetch("/api/ask", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: remove ? "dismiss" : "undismiss", value: key }) }); if (!r.ok) throw new Error("x"); }
    catch { setRemoved(!remove); onCount(remove ? 1 : -1); window.alert("Could not " + (remove ? "remove" : "restore") + " the alert. Reload and try again."); }
  };
  const td = "px-2 py-1.5 align-top";
  const link = "font-semibold underline decoration-stone-400 underline-offset-2 hover:text-red-700 whitespace-nowrap";
  const sel = "rounded-md border border-stone-400 bg-white px-1.5 py-0.5 text-[12.5px]";
  const btn = "rounded-md border border-black bg-black px-2 py-0.5 text-[12px] font-semibold text-white disabled:opacity-40";
  const tracker = `/?client=${a.client_id}${"enquiry_id" in a ? `&eq=${a.enquiry_id}` : ""}&period=all&tally=all&m=all&t=1`;
  const subject = a.kind === "reply" || a.kind === "quote" ? a.subject : null;
  return (
    <tr className={`border-t border-stone-300 ${removed || saved ? "opacity-40" : ""}`}>
      <td className={`${td} font-bold ${removed ? "line-through" : ""}`}>{a.company}{a.manager ? <div className="text-[11px] font-normal text-stone-600 no-underline">{a.manager}</div> : null}{saved ? <span className="ml-2 text-[11px] font-semibold text-emerald-800">✓ saved</span> : null}{removed ? <span className="ml-2 text-[11px] font-semibold text-stone-700 no-underline">removed</span> : null}</td>
      <td className={td}>
        <div>{WHAT(a)}</div>
        {subject ? <div className="max-w-[320px] truncate text-[12px] text-stone-600" title={subject}>{subject}</div> : null}
        {a.kind === "industry" || a.kind === "manager" ? (
          <div className="mt-1 flex flex-wrap items-center gap-1.5">
            {a.kind === "industry" ? (
              <>
                <select value={val} onChange={(e) => setVal(e.target.value)} className={sel}><option value="">— pick{a.suggestion ? ` (my guess: ${a.suggestion})` : ""} —</option>{INDUSTRIES.map((i) => <option key={i}>{i}</option>)}</select>
                <button className={btn} disabled={busy || !val || saved || removed} onClick={() => void post("/api/ask", { kind: "industry", client_id: a.client_id, value: val })}>Save</button>
              </>
            ) : (
              <>
                <select value={val} onChange={(e) => setVal(e.target.value)} className={sel}><option value="">— pick —</option>{managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
                <button className={btn} disabled={busy || !val || saved || removed} onClick={() => { if (window.confirm(`Make ${managers.find((m) => String(m.id) === val)?.name} the sales manager of ${a.company} and of all its enquiries?`)) void post("/api/company-manager", { client_id: a.client_id, manager_id: parseInt(val, 10) }); }}>Save</button>
              </>
            )}
          </div>
        ) : null}
      </td>
      <td className={`${td} whitespace-nowrap`}>{a.stage}</td>
      <td className={`${td} whitespace-nowrap`}>{a.days == null ? "—" : a.days === 0 ? "today" : `${a.days} day${a.days === 1 ? "" : "s"}`}</td>
      <td className={`${td} whitespace-nowrap`}>
        <a className={link} href={tracker}>Open row</a>
        {a.thread ? <> · <a className={link} href={`/mail/open?m=${encodeURIComponent(a.thread)}`} target="_blank" rel="noreferrer" title="Opens the mail in Gmail (or the app's own copy when it came to another mailbox)">Open mail ↗</a></> : null}
      </td>
      <td className={`${td} text-right whitespace-nowrap`}>
        {removed
          ? <button title="Put this alert back" className="rounded border border-stone-500 bg-white px-2 py-0.5 text-[11.5px] font-bold text-black opacity-100 hover:bg-stone-100" style={{ opacity: 1 }} onClick={() => void toggleRemove(false)}>Undo</button>
          : <button title="Remove this alert" aria-label={`Remove the alert for ${a.company}`} disabled={saved} className="rounded px-2 py-0.5 text-[18px] font-bold leading-none text-stone-500 hover:bg-red-100 hover:text-red-700" onClick={() => void toggleRemove(true)}>×</button>}
      </td>
    </tr>
  );
}

/** One slim strip above the tracker, closed until opened: what is pending (with a × on each alert) and what the app did from the Gmail labels in the last 48 hours. */
export default function AskCard({ asks, managers }: { asks: Ask[]; managers: { id: number; name: string }[] }) {
  const [rows] = useState(asks);                      // the list as it was when the page opened: rows never vanish or jump under the pointer
  const [left, setLeft] = useState(asks.length);
  const onCount = (d: number) => setLeft((n) => Math.max(0, n + d));
  const link = "font-semibold underline decoration-stone-400 underline-offset-2 hover:text-red-700 whitespace-nowrap";
  const th = "px-2 py-1";
  return (
    <details className="mb-2 rounded-lg border-2 border-black bg-sky-50 px-3 py-1 text-[13px] text-black">
      <summary className="cursor-pointer py-0.5 font-bold">
        Alerts to act on <span className="rounded-full bg-black px-1.5 text-[11.5px] text-white">{left}</span>
      </summary>
      {rows.length > 0 && (
        <table className="mt-1.5 w-full border-collapse text-left">
          <thead>
            <tr className="text-[11.5px] uppercase tracking-wide text-stone-600"><th className={th}>Company</th><th className={th}>What is pending</th><th className={th}>Stage</th><th className={th}>Waiting</th><th className={th}>Open</th><th className="w-14" /></tr>
          </thead>
          <tbody>{rows.map((a, i) => <Row key={`${a.kind}-${a.client_id}-${i}`} a={a} managers={managers} onCount={onCount} />)}</tbody>
        </table>
      )}
    </details>
  );
}
