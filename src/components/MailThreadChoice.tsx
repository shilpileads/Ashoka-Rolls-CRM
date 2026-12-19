"use client";
import { useState } from "react";

export interface ThreadOpt { key: string; title: string; subject: string; hint: string; href?: string }

/** Which mail conversation the quotation goes out on: the client's newest mail, the earlier quotation thread, another recent mail of the company, or a fresh mail. The subject follows the choice (and stays editable). */
export default function MailThreadChoice({ options, others = [], defaultKey, fallbackSubject }: { options: ThreadOpt[]; others?: ThreadOpt[]; defaultKey: string; fallbackSubject: string }) {
  const all = [...options, ...others];
  const [sel, setSel] = useState(defaultKey);
  const [subject, setSubject] = useState(all.find((o) => o.key === defaultKey)?.subject ?? fallbackSubject);
  const pick = (k: string) => { setSel(k); setSubject(all.find((o) => o.key === k)?.subject ?? fallbackSubject); };
  const row = "flex items-start gap-2 rounded-md border px-3 py-1.5 text-[13px] text-stone-950";
  const otherSel = others.some((o) => o.key === sel);
  return (
    <div className="space-y-2">
      <div className="text-[11px] font-bold uppercase tracking-wide text-stone-950">Send it on</div>
      {options.map((o) => (
        <label key={o.key} className={`${row} ${sel === o.key ? "border-stone-900 bg-stone-100" : "border-stone-300 bg-white"}`}>
          <input type="radio" name="trail" value={o.key} checked={sel === o.key} onChange={() => pick(o.key)} className="mt-1" />
          <span><b>{o.title}</b><br />{o.hint}{o.href ? <>{" "}<a href={o.href} target="_blank" rel="noreferrer" className="font-semibold text-sky-800 underline">Open this mail in Gmail</a></> : null}</span>
        </label>
      ))}
      {others.length > 0 && (
        <label className={`${row} ${otherSel ? "border-stone-900 bg-stone-100" : "border-stone-300 bg-white"}`}>
          <input type="radio" name="trail" value={otherSel ? sel : others[0].key} checked={otherSel} onChange={() => pick(others[0].key)} className="mt-1" />
          <span className="flex-1"><b>Another recent mail from this company</b><br />
            <select value={otherSel ? sel : others[0].key} onChange={(e) => pick(e.target.value)} className="mt-1 w-full max-w-xl rounded border border-stone-400 bg-white px-2 py-1 text-[13px] text-stone-950">
              {others.map((o) => <option key={o.key} value={o.key}>{o.hint}</option>)}
            </select>
          </span>
        </label>
      )}
      <label className={`${row} ${sel === "none" ? "border-stone-900 bg-stone-100" : "border-stone-300 bg-white"}`}>
        <input type="radio" name="trail" value="none" checked={sel === "none"} onChange={() => pick("none")} className="mt-1" />
        <span><b>A new mail</b><br />Starts a fresh conversation.</span>
      </label>
      <input name="subject" value={subject} onChange={(e) => setSubject(e.target.value)} className="w-full rounded-md border border-stone-400 bg-white px-3 py-1.5 text-[14px] text-stone-950" />
    </div>
  );
}
