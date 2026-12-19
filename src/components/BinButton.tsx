"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { binEnquiry } from "@/lib/binActions";

/** The bin icon on a tracker row. Asks first; the enquiry can be restored from the Bin page. */
export default function BinButton({ id, label }: { id: number; label: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [err, setErr] = useState("");
  return (
    <button type="button" disabled={pending} title={err || "Move to the bin (can be restored)"} aria-label="Move to the bin"
      onClick={() => {
        if (!window.confirm(`Move this enquiry from ${label} to the bin?\n\nIt disappears from the lists and totals. Nothing is erased: you can restore it from the Bin page.`)) return;
        start(async () => { const r = await binEnquiry(id); if (r?.error) setErr(r.error); else router.refresh(); });
      }}
      className={`rounded p-1 text-stone-400 hover:bg-red-50 hover:text-red-700 ${pending ? "opacity-40" : ""}`}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14M10 11v6M14 11v6" /></svg>
    </button>
  );
}
