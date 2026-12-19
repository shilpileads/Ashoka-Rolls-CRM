"use client";
import { useState } from "react";

/** On a roller row: a "Ready" button and a note box. Saves by itself, and says who wrote the note and when. */
export default function RollerReady({ id, ready: r0, readyOn, note: n0, noteBy, noteAt, inside }: { id: number; ready: boolean; readyOn: string | null; note: string; noteBy: string | null; noteAt: string | null; inside: boolean }) {
  const [ready, setReady] = useState(r0);
  const [note, setNote] = useState(n0);
  const [saved, setSaved] = useState(n0);
  const [by, setBy] = useState(noteBy);
  const [at, setAt] = useState(noteAt);
  const [msg, setMsg] = useState("");
  const post = async (body: Record<string, unknown>) => {
    setMsg("Saving…");
    const r = await fetch("/api/jobwork/roller-note", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, ...body }) });
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; by?: string };
    if (r.ok && j.ok) { setMsg("Saved ✓"); return j; }
    setMsg(j.error ?? "Could not save"); return null;
  };
  const toggle = async () => { const next = !ready; setReady(next); const j = await post({ ready: next }); if (!j) setReady(!next); };
  const saveNote = async () => {
    if (note.trim() === saved.trim()) return;
    const j = await post({ note });
    if (j) { setSaved(note.trim()); setBy(note.trim() ? j.by ?? null : null); setAt(note.trim() ? new Date().toISOString() : null); }
  };
  const when = at ? new Date(at).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : "";
  return (
    <div className="min-w-[210px]">
      {inside ? (
        <button type="button" onClick={toggle} className={`rounded-md border px-2.5 py-1 text-[12px] font-bold ${ready ? "border-emerald-700 bg-emerald-600 text-white" : "border-stone-300 bg-white text-stone-700 hover:border-emerald-600"}`}
          title={ready ? "Marked ready for dispatch. Click to undo." : "Click when this roller is ready to go"}>{ready ? `✓ Ready${readyOn ? " · " + new Date(readyOn).toLocaleDateString("en-GB", { day: "numeric", month: "short" }) : ""}` : "Mark ready"}</button>
      ) : null}
      <textarea value={note} rows={2} placeholder="Add a note…" onChange={(e) => setNote(e.target.value)} onBlur={saveNote}
        className="mt-1 block w-full resize-y rounded border border-stone-300 bg-white px-1.5 py-1 text-[12.5px] text-black" />
      <div className="text-[10.5px] text-stone-500">{by && saved ? `${by}${when ? " · " + when : ""}` : ""}{msg ? <span className="ml-1 font-semibold text-emerald-700">{msg}</span> : null}</div>
    </div>
  );
}
