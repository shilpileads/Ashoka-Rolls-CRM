"use client";
import { useState } from "react";
import type { SentCosting } from "@/lib/share";

/** "Send to MD": saves the sheet, puts it on the link, and opens WhatsApp to the MD with the message ready. Nothing else is shown on the sheet.
 *  Hidden on the shared sheet itself. */
export default function SendToMd({ enquiryId, disabled, onSave }: { enquiryId: number; disabled: boolean; onSave?: () => unknown }) {
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const send = async () => {
    setErr(""); setBusy(true);
    const win = window.open("", "_blank"); // opened first so the browser allows it; filled in once the link is ready
    if (win) win.document.write("<p style='font:16px sans-serif;padding:24px'>Making the link for the MD. This can take up to a minute...</p>");
    try {
      if (onSave && (await onSave()) === false) throw new Error("The costing could not be saved, so nothing was sent.");
      const j = await (await fetch("/api/costing/share", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enquiry_id: enquiryId }) })).json();
      if (j.error) throw new Error(j.error);
      const to = (j as SentCosting).whatsapp;
      if (win) win.location.href = to; else window.location.href = to; // a blocked new window: WhatsApp opens in this one
    } catch (e) { win?.close(); setErr(e instanceof Error ? e.message : "Could not make the link."); }
    setBusy(false);
  };
  return (
    <span className="no-share" style={{ display: "contents" }}>
      <button type="button" className="btn go no-share" disabled={disabled || busy} onClick={send} title={disabled ? "The total is still NA: fill the red items first" : "Opens WhatsApp to the MD with a link to this sheet"}>{busy ? "Making the link..." : "Send to MD"}</button>
      {/* order 99: an error sits under the whole row of buttons, not between them */}
      {err ? <span className="no-share" style={{ order: 99, flexBasis: "100%", color: "var(--red)", fontWeight: 700 }}>{err}</span> : null}
    </span>
  );
}
