"use client";
import { useEffect, useState } from "react";

interface Brief {
  what_it_is: string; drawings: string[]; do_we: { verdict: string; why: string; ask_who: string | null };
  missing: string[]; next: string[]; reply: string | null; precedents: string[];
}

const TONE: Record<string, { label: string; cls: string }> = {
  yes: { label: "We do this", cls: "bg-emerald-100 text-emerald-900" },
  partly: { label: "Partly", cls: "bg-amber-100 text-amber-900" },
  ask: { label: "Ask first", cls: "bg-amber-100 text-amber-900" },
  no: { label: "Not for us", cls: "bg-red-100 text-red-900" },
};

/** The briefing on a mail: what it is, what the drawings show, do we do it, what is missing, what to do next. */
export default function MailBrief({ mid }: { mid: string }) {
  const [b, setB] = useState<Brief | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState(false);
  const [copied, setCopied] = useState(false);
  const load = (fresh = false, cached = false) => {
    if (!cached) setBusy(true);
    setErr("");
    fetch(`/api/mail-brief?m=${encodeURIComponent(mid)}${fresh ? "&fresh=1" : ""}${cached ? "&cached=1" : ""}`).then((r) => r.json()).then((j) => { if (j.error) setErr(j.error); else setB(j.brief); }).catch(() => setErr("Could not reach the app.")).finally(() => { setBusy(false); setChecked(true); });
  };
  useEffect(() => { load(false, true); }, [mid]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!b && !busy && !err) return checked ? <button type="button" onClick={() => load()} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-[13px] font-medium text-stone-700 hover:bg-stone-50">✦ Brief me on this mail <span className="text-stone-400">(uses AI, about a minute)</span></button> : null;
  if (busy && !b) return <div className="rounded-xl border border-stone-200 bg-white p-3 text-[13px] text-stone-500">Reading the mail and its drawings for a briefing… about a minute the first time.</div>;
  if (err) return <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-[13px] text-red-800">{err} <button type="button" onClick={() => load(true)} className="ml-2 underline">Try again</button></div>;
  if (!b) return null;
  const t = TONE[b.do_we?.verdict] ?? TONE.ask;
  return (
    <div className="space-y-2 rounded-xl border border-stone-300 bg-white p-3 text-[13px] leading-relaxed">
      <div className="flex items-center gap-2"><span className="text-[11px] font-bold uppercase tracking-wide text-stone-500">Briefing</span>
        <button type="button" onClick={() => load(true)} disabled={busy} className="ml-auto text-[11px] text-sky-700 underline disabled:opacity-50">{busy ? "Working…" : "Read again"}</button></div>
      <div>{b.what_it_is}</div>
      {b.drawings.length > 0 && <ul className="list-disc space-y-0.5 pl-5 text-stone-700">{b.drawings.map((d, i) => <li key={i}>{d}</li>)}</ul>}
      <div className="rounded-md bg-stone-50 p-2">
        <span className={`mr-2 rounded-full px-2 py-0.5 text-[11px] font-bold ${t.cls}`}>{t.label}</span>{b.do_we?.why}
        {b.do_we?.ask_who && <span className="font-semibold"> Ask {b.do_we.ask_who}.</span>}
      </div>
      {b.missing.length > 0 && <div><div className="text-[11px] font-bold uppercase tracking-wide text-stone-500">Needed before we can quote</div><ul className="list-disc pl-5">{b.missing.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
      {b.next.length > 0 && <div><div className="text-[11px] font-bold uppercase tracking-wide text-stone-500">Next</div><ol className="list-decimal pl-5">{b.next.map((x, i) => <li key={i}>{x}</li>)}</ol></div>}
      {b.reply && (
        <details className="rounded-md border border-stone-200 p-2">
          <summary className="cursor-pointer font-semibold text-sky-800">Reply asking for what is missing</summary>
          <pre className="mt-2 whitespace-pre-wrap font-sans text-[12.5px]">{b.reply}</pre>
          <button type="button" onClick={() => { void navigator.clipboard.writeText(b.reply!); setCopied(true); setTimeout(() => setCopied(false), 2000); }} className="mt-1 rounded border border-stone-300 px-2 py-1 text-[12px] hover:bg-stone-50">{copied ? "Copied" : "Copy"}</button>
        </details>
      )}
      {b.precedents.length > 0 && <details className="text-[12px] text-stone-600"><summary className="cursor-pointer">What our records hold on similar jobs ({b.precedents.length})</summary><ul className="mt-1 list-disc pl-5">{b.precedents.map((x, i) => <li key={i}>{x}</li>)}</ul></details>}
    </div>
  );
}
