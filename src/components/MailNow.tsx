"use client";
import { useState } from "react";

type Made = { company: string; subject: string | null; rolls: number; docs: number };

/** "Pick enquiry from Gmail": the app looks at Gmail only when this is pressed. It reads the new mail, makes an enquiry from each mail marked "0 Create enquiry", and says what it made. */
export default function MailNow() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [made, setMade] = useState<Made[]>([]);
  async function go() {
    setBusy(true); setMsg(null); setMade([]);
    try {
      const r = await fetch("/api/mail/pick", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      const j = (await r.json()) as { error?: string; created?: Made[]; failed?: number; newMail?: number; needsPermission?: boolean };
      if (j.error) setMsg(j.error);
      else if (j.needsPermission) setMsg("The app has no permission to read the Gmail labels.");
      else {
        setMade(j.created ?? []);
        setMsg(j.created?.length ? `${j.created.length} enquiry made:` : j.failed ? "Could not make an enquiry from the marked mail: it now has the label 'Could not create' in Gmail." : "No new mail marked Create enquiry.");
      }
    } catch { setMsg("Could not reach the app. Try again."); }
    setBusy(false);
  }
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button type="button" onClick={go} disabled={busy} className="rounded-full border border-stone-400 bg-white px-3 py-1 text-[12px] font-semibold text-stone-900 hover:border-black disabled:opacity-50">{busy ? "Reading Gmail…" : "Pick enquiry from Gmail"}</button>
      {msg ? <span className="max-w-[18rem] text-[11px] leading-tight text-stone-800">{msg}</span> : null}
      {made.map((m, i) => <span key={i} className="max-w-[18rem] text-[11px] font-semibold leading-tight text-emerald-800">{m.company} · {m.subject ?? "enquiry"} · {m.rolls} roll line{m.rolls === 1 ? "" : "s"}, {m.docs} file{m.docs === 1 ? "" : "s"} saved</span>)}
    </span>
  );
}
