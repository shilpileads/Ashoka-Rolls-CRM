"use client";
import { useArrowPick } from "@/components/useArrowPick";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

interface Row { id: number; company: string; d: string | null; subject: string | null }

/** In the ⋯ menu of an enquiry: "This is a duplicate: merge it into another enquiry". Search the other one, pick it, confirm. */
export default function MergeEnquiry({ id }: { id: number }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const type = (v: string) => {
    setQ(v); clearTimeout(timer.current);
    if (v.trim().length < 2) { setRows([]); return; }
    timer.current = setTimeout(async () => { try { setRows(((await (await fetch(`/api/enquiry-search?q=${encodeURIComponent(v.trim())}`)).json()) as { rows: Row[] }).rows.filter((r) => r.id !== id)); } catch { /* no list */ } }, 200);
  };
  const merge = async (r: Row) => {
    if (!window.confirm(`Merge this enquiry into the one for ${r.company}${r.subject ? " (" + r.subject + ")" : ""}?\n\nAll its mails, quotations, POs and files move there. This enquiry disappears from the lists.`)) return;
    setBusy(true); setErr("");
    try {
      const j = await (await fetch("/api/enquiry/merge", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: id, into: r.id }) })).json();
      if (j.error) { setErr(j.error); return; }
      router.push(`/enquiries/${j.into}`);
    } finally { setBusy(false); }
  };
  const nav = useArrowPick(rows.length, (i) => { if (!busy) void merge(rows[i]); }, q);
  return (
    <div className="border-t border-stone-300 p-2 text-stone-950">
      <div className="mb-1 text-[12px] font-semibold">Merge into another enquiry</div>
      <input value={q} onChange={(e) => type(e.target.value)} onKeyDown={nav.onKeyDown} placeholder="Type the company name" className="w-full rounded border border-stone-400 bg-white px-2 py-1 text-[12.5px] text-stone-950" />
      {rows.length > 0 && (
        <div ref={nav.list} className="mt-1 max-h-48 overflow-auto rounded border border-stone-300">
          {rows.map((r, i) => (
            <button key={r.id} type="button" disabled={busy} onClick={() => void merge(r)} data-pick={i === nav.sel ? "on" : undefined} onMouseEnter={() => nav.setSel(i)} className={`${i === nav.sel ? "bg-stone-200" : ""} block w-full border-b border-stone-200 px-2 py-1 text-left text-[12.5px] last:border-0 hover:bg-stone-100`}>
              <span className="font-semibold">{r.company}</span> · {r.d ?? ""} · {r.subject ?? ""}
            </button>
          ))}
        </div>
      )}
      {err && <div className="mt-1 text-[12px] font-semibold text-red-700">{err}</div>}
    </div>
  );
}
