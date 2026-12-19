"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

/** A small "x" beside a file or link on an enquiry: takes it off that enquiry after a confirmation (the file itself is kept). */
export function RemoveFile({ docId, enquiryId, name }: { docId: number; enquiryId: number; name: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  async function remove() {
    if (!window.confirm(`Remove "${name}" from this enquiry?\n\nThe file is not deleted from the computer; it is only taken off this enquiry.`)) return;
    setBusy(true);
    try {
      const r = await fetch("/api/enquiry-files/remove", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ doc_id: docId, enquiry_id: enquiryId }) });
      if (r.ok) router.refresh(); else window.alert("Could not remove it. Reload the page and try again.");
    } catch { window.alert("Could not remove it. Reload the page and try again."); }
    setBusy(false);
  }
  return <button type="button" title="Remove from this enquiry" disabled={busy} onClick={() => void remove()} className="ml-1 shrink-0 rounded px-1 text-[12px] font-bold leading-none text-stone-500 hover:bg-red-100 hover:text-red-700">×</button>;
}
