"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

interface Step { key: string; label: string; done: boolean; note: string }

/** The quotation's journey: Prepared, Sent to manager, Sent to MD, MD approved, Draft email, Email sent. Each step turns green when it is done; the next ones are buttons that do it. */
export default function QuoteJourney({ quoteId, steps, draftHref }: { quoteId: number; steps: Step[]; draftHref: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const act = async (key: string) => {
    setBusy(key); setMsg("");
    try {
      const r = await fetch("/api/desk/quote-action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ quoteId, action: key }) });
      const j = await r.json();
      if (!r.ok || j.error) { setMsg(j.error ?? "Could not do that."); return; }
      if (j.wa) window.open(j.wa, "_blank");
      setMsg(j.note ?? "");
      router.refresh();
    } catch { setMsg("Could not reach the app."); } finally { setBusy(""); }
  };
  const label = (k: string, done: boolean) => (k === "mgr" ? (done ? "Send again" : "Send on WhatsApp") : k === "md" ? (done ? "Send again" : "Send on WhatsApp") : k === "approve" ? "Mark approved" : k === "draft" ? (done ? "Open again" : "Open draft") : k === "send" ? (done ? "Send again" : "Send email") : "");
  return (
    <div className="rounded-xl border border-stone-300 bg-white p-4 shadow-sm">
      <ol className="grid gap-2 text-[13px] sm:grid-cols-3 lg:grid-cols-6">
        {steps.map((s) => {
          const canDo = s.key !== "prepared" && !(s.done && s.key === "approve");
          const toDraft = s.key === "draft" || s.key === "send";
          return (
            <li key={s.key} className={`flex flex-col rounded-lg border-2 p-2.5 ${s.done ? "border-emerald-600 bg-emerald-50 text-emerald-950" : "border-stone-300 bg-white text-stone-950"}`}>
              <div className="font-semibold">{s.done ? "✓ " : ""}{s.label}</div>
              <div className="mt-0.5 min-h-[1.1rem] text-[12px]">{s.note || (s.done ? "" : "not yet")}</div>
              {canDo && (toDraft
                ? <Link href={draftHref} className="mt-2 rounded-md border border-stone-500 bg-white px-2 py-1 text-center text-[12px] font-semibold text-stone-950 hover:border-red-600 hover:text-red-700">{label(s.key, s.done)}</Link>
                : <button type="button" disabled={!!busy} onClick={() => void act(s.key)} className="mt-2 rounded-md border border-stone-500 bg-white px-2 py-1 text-[12px] font-semibold text-stone-950 hover:border-red-600 hover:text-red-700 disabled:opacity-50">{busy === s.key ? "…" : label(s.key, s.done)}</button>)}
            </li>
          );
        })}
      </ol>
      {msg && <div className="mt-2 text-[13px] font-semibold text-stone-950">{msg}</div>}
      {!steps.find((x) => x.key === "send")?.done && (
        <div className="mt-2 text-[12.5px] text-stone-900">Mailed it yourself from Gmail? <button type="button" disabled={!!busy} onClick={() => { if (window.confirm("Mark this quotation as sent to the client? Nothing is emailed.")) void act("send"); }} className="font-semibold underline hover:text-red-700">Mark as sent</button></div>
      )}
    </div>
  );
}
