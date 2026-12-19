"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

const timeTxt = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });

/** One simple line: when the dashboard's data was last updated, and a Refresh button. */
export default function AsOfBar({ updatedAt }: { updatedAt: string | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <div className="mb-3 flex items-center gap-3 text-[13px]">
      <span className="text-stone-700">Last updated <b className="text-stone-900">{updatedAt ? timeTxt(updatedAt) : "—"}</b></span>
      <button type="button" disabled={busy} onClick={() => { setBusy(true); router.refresh(); setTimeout(() => setBusy(false), 900); }}
        className="rounded-md border border-stone-400 bg-white px-3 py-1 text-[12.5px] font-semibold hover:border-stone-800 disabled:opacity-50">{busy ? "Refreshing…" : "↻ Refresh"}</button>
    </div>
  );
}
