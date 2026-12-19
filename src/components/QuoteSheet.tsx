"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

/** "Working sheet" of a quotation: a link to where it was costed (for example a Google Sheet) and a note of what was changed and why. Click the pencil to set or change them. */
export function QuoteSheet({ id, url, note, compact = false }: { id: number; url: string | null; note: string | null; compact?: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [u, setU] = useState(url ?? "");
  const [n, setN] = useState(note ?? "");
  const [msg, setMsg] = useState("");
  async function save() {
    setMsg("");
    try {
      const r = await fetch("/api/quote-sheet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, url: u, note: n }) });
      if (r.ok) { setOpen(false); router.refresh(); } else setMsg((await r.json().catch(() => ({}))).error ?? "Not saved");
    } catch { setMsg("Not saved - reload the page"); }
  }
  return (
    <span className="relative inline-flex flex-wrap items-center gap-x-1.5">
      {url ? <a href={url} target="_blank" rel="noreferrer" className="text-red-700 hover:underline" title={note ?? "Open the working sheet"}>sheet ↗</a> : <span>NA</span>}
      {note && !compact ? <span className="text-stone-700">· {note}</span> : null}
      <button type="button" onClick={() => setOpen((v) => !v)} title="Set the working sheet link and note" className="inline-flex h-4 w-4 items-center justify-center rounded-full border border-red-300 bg-red-50 text-[10px] font-bold leading-none text-red-700 hover:bg-red-100">{url || note ? "✎" : "+"}</button>
      {open ? (
        <span className="absolute left-0 top-6 z-40 block w-72 whitespace-normal rounded-lg border border-stone-300 bg-white p-2.5 text-[11px] text-black shadow-xl">
          <span className="block font-semibold">Working sheet link</span>
          <input value={u} onChange={(e) => setU(e.target.value)} placeholder="https://docs.google.com/spreadsheets/…" className="mb-1.5 mt-0.5 w-full rounded border border-stone-400 px-1.5 py-1" />
          <span className="block font-semibold">Note: what was changed and why</span>
          <textarea value={n} onChange={(e) => setN(e.target.value)} rows={4} className="mt-0.5 w-full rounded border border-stone-400 px-1.5 py-1" />
          <span className="mt-1.5 flex items-center gap-2"><button type="button" onClick={() => void save()} className="rounded bg-black px-2.5 py-1 font-semibold text-white">Save</button><button type="button" onClick={() => setOpen(false)} className="rounded border border-stone-400 px-2.5 py-1 font-semibold">Cancel</button><span className="font-semibold text-red-700">{msg}</span></span>
        </span>
      ) : null}
    </span>
  );
}
