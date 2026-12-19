"use client";
import { shownNo } from "@/lib/enqno";
import { useState } from "react";
import { useArrowPick } from "@/components/useArrowPick";
import { useRouter } from "next/navigation";
import { moveQuote } from "@/lib/actions";

type Hit = { id: number; enquiry_no: string; company: string; d: string | null; subject: string | null };

/** "Wrong company?": search for the right enquiry and move this unsent quotation there. */
export default function MoveQuote({ quoteId }: { quoteId: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const search = (v: string) => {
    setQ(v);
    if (v.trim().length < 2) { setHits([]); return; }
    fetch(`/api/enquiry-search?q=${encodeURIComponent(v.trim())}`).then((r) => r.json()).then((j) => setHits(j.rows ?? [])).catch(() => setHits([]));
  };
  const move = async (h: Hit) => {
    if (!window.confirm(`Move this quotation to ${h.company} ${shownNo(h.enquiry_no) ? "(" + shownNo(h.enquiry_no) + ")" : ""}?\n\nIts number takes that company's code, and you can check everything before sending.`)) return;
    setBusy(true); setMsg("");
    const r = await moveQuote(quoteId, h.id);
    setBusy(false);
    if (r.error) setMsg(r.error); else router.push(`/enquiries/${r.to}/quote?edit=${quoteId}`);
  };
  const nav = useArrowPick(hits.length, (i) => { if (!busy) void move(hits[i]); }, q);
  return (
    <span className="relative">
      <button type="button" onClick={() => setOpen(!open)} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm hover:bg-stone-50">Wrong company?</button>
      {open && (
        <div className="absolute left-0 top-10 z-30 w-[26rem] max-w-[90vw] rounded-xl border border-stone-300 bg-white p-3 text-[13px] shadow-xl">
          <div className="mb-1 font-semibold">Move this quotation to another company</div>
          <input autoFocus value={q} onChange={(e) => search(e.target.value)} onKeyDown={nav.onKeyDown} placeholder="Type the company name or the enquiry number" className="w-full rounded border border-stone-300 px-2 py-1.5" />
          <div ref={nav.list} className="mt-2 max-h-64 overflow-auto">
            {hits.map((h, i) => (
              <button key={h.id} type="button" disabled={busy} onClick={() => move(h)} data-pick={i === nav.sel ? "on" : undefined} onMouseEnter={() => nav.setSel(i)} className={`${i === nav.sel ? "bg-red-50" : ""} block w-full rounded px-2 py-1.5 text-left hover:bg-red-50 disabled:opacity-50`}>
                <b>{h.company}</b> <span className="text-stone-500">{shownNo(h.enquiry_no) ? shownNo(h.enquiry_no) + " · " : ""}{h.d ?? ""}</span><div className="truncate text-[12px] text-stone-600">{h.subject}</div>
              </button>
            ))}
            {q.trim().length >= 2 && hits.length === 0 && <div className="px-2 py-2 text-stone-500">No enquiry found. Make the enquiry for that company first, then move the quotation to it.</div>}
          </div>
          {msg && <div className="mt-2 rounded bg-red-50 p-2 text-red-800">{msg}</div>}
        </div>
      )}
    </span>
  );
}
