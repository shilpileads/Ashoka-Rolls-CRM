"use client";
import { useEffect, useState } from "react";

interface R {
  company: string; summary: string; location: string | null; size: string | null; products: string | null;
  uses_rolls: "yes" | "maybe" | "no"; why: string; legit: "looks real" | "unclear" | "suspicious"; red_flags: string[]; recommendation: string;
  sources: { title: string; url: string }[]; at: string;
}
const ROLLS = { yes: ["Runs machines that need rolls", "bg-emerald-100 text-emerald-900"], maybe: ["May need rolls", "bg-amber-100 text-amber-900"], no: ["Unlikely to need our rolls", "bg-red-100 text-red-900"] } as const;
const LEGIT = { "looks real": "bg-emerald-100 text-emerald-900", unclear: "bg-amber-100 text-amber-900", suspicious: "bg-red-100 text-red-900" } as const;

/** Looks the sender's company up on the web, so a person can see whether it is worth a quotation before making the enquiry. */
export default function CompanyResearch({ mid }: { mid: string }) {
  const [r, setR] = useState<R | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [loaded, setLoaded] = useState(false);
  const go = (fresh = false) => {
    setBusy(true); setErr("");
    fetch(`/api/company-research?m=${encodeURIComponent(mid)}${fresh ? "&fresh=1" : ""}`).then((x) => x.json()).then((j) => { if (j.error) setErr(j.error); else setR(j.research); }).catch(() => setErr("Could not reach the app.")).finally(() => setBusy(false));
  };
  useEffect(() => { fetch(`/api/company-research?m=${encodeURIComponent(mid)}&cached=1`).then((x) => x.json()).then((j) => setR(j.research ?? null)).catch(() => undefined).finally(() => setLoaded(true)); }, [mid]);
  if (!loaded) return null;
  if (!r) return (
    <div className="rounded-xl border border-stone-300 bg-white p-3 text-[13px]">
      <button type="button" onClick={() => go()} disabled={busy} className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 font-semibold text-sky-900 hover:border-sky-600 disabled:opacity-50">{busy ? "Searching the web… about a minute" : "Research this company on the web"}</button>
      <span className="ml-2 text-stone-500">Who they are, whether they run machines that need rolls, and anything suspicious.</span>
      {err && <div className="mt-2 text-red-800">{err}</div>}
    </div>
  );
  const rl = ROLLS[r.uses_rolls] ?? ROLLS.maybe;
  return (
    <div className="space-y-2 rounded-xl border border-stone-300 bg-white p-3 text-[13px] leading-relaxed">
      <div className="flex items-center gap-2"><span className="text-[11px] font-bold uppercase tracking-wide text-stone-500">Web research · {r.company}</span>
        <button type="button" onClick={() => go(true)} disabled={busy} className="ml-auto text-[11px] text-sky-700 underline disabled:opacity-50">{busy ? "Searching…" : "Search again"}</button></div>
      <div>{r.summary}</div>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${rl[1]}`}>{rl[0]}</span>
        <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${LEGIT[r.legit] ?? LEGIT.unclear}`}>{r.legit}</span>
        {r.location && <span className="text-stone-600">{r.location}</span>}
      </div>
      {r.products && <div><b>Makes / runs:</b> {r.products}</div>}
      {r.size && <div><b>Size:</b> {r.size}</div>}
      <div className="rounded-md bg-stone-50 p-2"><b>Do they need our rolls?</b> {r.why}</div>
      {r.red_flags.length > 0 && <ul className="list-disc pl-5 text-red-800">{r.red_flags.map((x, i) => <li key={i}>{x}</li>)}</ul>}
      <div className="rounded-md bg-amber-50 p-2"><b>Suggestion:</b> {r.recommendation}</div>
      {r.sources.length > 0 && <div className="text-[12px] text-stone-600">Sources: {r.sources.map((s, i) => <a key={i} href={s.url} target="_blank" rel="noreferrer" className="mr-2 text-sky-700 underline">{s.title || s.url}</a>)}</div>}
    </div>
  );
}
