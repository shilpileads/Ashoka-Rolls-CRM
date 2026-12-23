"use client";
import { useState } from "react";

/** The private "how this price was arrived at" note of a quotation: always visible when the quotation is opened, editable here, never printed and never sent to the client. */
export default function InternalNote({ quoteId, initial }: { quoteId: number; initial: string }) {
  const [text, setText] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const dirty = text !== saved;
  const save = async () => {
    setBusy(true); setErr("");
    try {
      const r = await fetch("/api/quote-internal-note", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: quoteId, note: text }) });
      const j = await r.json(); if (!r.ok || j.error) setErr(j.error ?? "Could not save."); else setSaved(text.trim());
    } catch { setErr("Could not reach the app."); }
    setBusy(false);
  };
  return (
    <div className="rounded-xl border border-violet-300 bg-violet-50/60 p-3">
      <div className="text-[11px] font-bold uppercase tracking-wide text-violet-900">How this price was arrived at <span className="font-semibold normal-case text-violet-800">· internal, never printed, never sent to the client</span></div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(14, Math.max(3, text.split("\n").length + 1))} placeholder="e.g. Mohit's price 11,000 + our addition 2,000 + bearings 4,000 = 17,000" className="mt-1.5 w-full rounded-md border border-violet-300 bg-white px-3 py-2 text-[13.5px] text-stone-950" />
      <div className="mt-1.5 flex items-center gap-3">
        <button type="button" disabled={!dirty || busy} onClick={save} className="rounded-md bg-violet-800 px-3 py-1.5 text-[13px] font-semibold text-white disabled:opacity-40">{busy ? "Saving…" : "Save note"}</button>
        {!dirty && saved ? <span className="text-[12.5px] text-emerald-800">Saved</span> : null}
        {err ? <span className="text-[12.5px] text-red-700">{err}</span> : null}
      </div>
    </div>
  );
}
