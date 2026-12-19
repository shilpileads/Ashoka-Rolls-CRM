"use client";
import { useState } from "react";

/** The x beside a roller line's tab on the costing sheet: asks, then takes that line off the enquiry. Never shown on the MD's link. */
export default function RemoveLine({ enquiryId, rollId, name, current }: { enquiryId: number; rollId: number; name: string; current: boolean }) {
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!window.confirm(`Remove roller line "${name}" from this enquiry? Its costing goes with it. (A copy is kept.)`)) return;
    setBusy(true);
    try {
      const r = await fetch("/api/costing/remove-line", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enquiry_id: enquiryId, roll_id: rollId }) });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!r.ok || !j.ok) throw new Error(j.error ?? "Could not remove it. Try again.");
      if (current) window.location.assign(`/enquiries/${enquiryId}/costing`); else window.location.reload();
    } catch (e) { window.alert((e as Error).message); setBusy(false); }
  };
  return (
    <button type="button" className="no-share" disabled={busy} onClick={() => void go()} title={`Remove this roller line: ${name}`} aria-label={`Remove roller line ${name}`}
      style={{ alignSelf: "stretch", marginLeft: -4, minWidth: 28, border: "1px solid var(--line)", borderRadius: 6, background: "#fff", color: "#b91c1c", fontWeight: 800, fontSize: 15, lineHeight: 1, cursor: "pointer" }}>
      ×
    </button>
  );
}
