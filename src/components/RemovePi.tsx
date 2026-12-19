"use client";
import { useState } from "react";

/** "Remove this version" on a PI that has more than one version: asks, then takes that version away (a copy is kept) and opens the newest one left. */
export default function RemovePi({ piId, label }: { piId: number; label: string }) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!window.confirm(`Remove ${label} of this PI? The other versions stay. (A copy is kept.)`)) return;
    setBusy(true);
    try {
      const r = await fetch("/api/pi/remove", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ pi_id: piId }) });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; goto?: number };
      if (!r.ok || !j.ok) throw new Error(j.error ?? "Could not remove it. Try again.");
      window.location.assign(`/pi/${j.goto}`);
    } catch (e) { window.alert((e as Error).message); setBusy(false); }
  };
  return (
    <button type="button" disabled={busy} onClick={() => void go()} title={`Remove ${label} (the other versions stay)`}
      className="rounded-md border border-red-300 bg-white px-3 py-1.5 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-40">Remove this version</button>
  );
}
