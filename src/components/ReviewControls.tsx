"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

async function save(ids: number[], on: boolean): Promise<boolean> {
  try {
    const r = await fetch("/api/review", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ids, on }) });
    return r.ok;
  } catch { return false; }
}

/** The "reviewed" tick under a company in the tracker. It saves at once; it only stays ticked if the save worked, and it always follows what the page says is saved (also after a refresh). */
export function ReviewedBox({ id, reviewed }: { id: number; reviewed: boolean }) {
  const [on, setOn] = useState(reviewed);
  const [bad, setBad] = useState(false);
  const [busy, setBusy] = useState(false);
  // the page was refreshed (for example after "Mark these as reviewed"): show what is saved now
  useEffect(() => { setOn(reviewed); }, [reviewed]);   // only when the page's own value changes: a tick just saved stays until the page says otherwise
  return (
    <label className={`mt-1 inline-flex cursor-pointer items-center gap-1.5 rounded-md border-2 px-2 py-0.5 text-[12px] font-bold ${on ? "border-emerald-700 bg-emerald-100 text-emerald-900" : "border-stone-400 bg-white text-black"}`}
      title="Tick when you have read this journey and it is right. It saves at once.">
      <input type="checkbox" checked={on} className="h-4 w-4 cursor-pointer accent-emerald-700" disabled={busy}
        onChange={async (e) => {
          const v = e.target.checked; setOn(v); setBad(false); setBusy(true);
          const ok = await save([id], v);
          setBusy(false);
          if (!ok) { setOn(!v); setBad(true); }
        }} />
      {bad ? <span className="text-red-700">Not saved - reload the page</span> : on ? "Reviewed ✓" : "Reviewed?"}
    </label>
  );
}

/** One button: everything shown in the tracker right now is marked as reviewed. */
export function MarkShownReviewed({ ids }: { ids: number[] }) {
  const router = useRouter();
  const [msg, setMsg] = useState("");
  if (!ids.length) return null;
  return (
    <button type="button" className="rounded-lg border-2 border-black bg-white px-3 py-1 text-[12px] font-bold text-black hover:bg-amber-100"
      onClick={async () => {
        if (!window.confirm(`Mark the ${ids.length} enquiries shown below as reviewed?`)) return;
        if (await save(ids, true)) { setMsg("Marked ✓"); router.refresh(); } else setMsg("Not saved - reload the page");
      }}>
      {msg || `Mark these ${ids.length} as reviewed`}
    </button>
  );
}
