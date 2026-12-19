"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

/** Type it in plain words; the quotation is made (or changed) and opens ready to download. */
export default function AiQuoteBox({ quoteId, placeholder, button }: { quoteId?: number; placeholder: string; button: string }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [needs, setNeeds] = useState<{ q: string; options?: string[] }[]>([]);
  const [spec, setSpec] = useState<unknown>(null);
  const router = useRouter();
  const go = async (say?: string) => {
    const sent = say ?? text;
    setBusy(true); setErr("");
    try {
      const r = await fetch("/api/quote-ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: sent, quoteId: quoteId ?? null, spec }) });
      const j = await r.json();
      if (!r.ok || j.error) { setErr(j.error ?? "Could not do that."); setBusy(false); return; }
      if (j.needs) { setNeeds(j.needs); setSpec(j.spec); setText(""); setBusy(false); return; }
      setNeeds([]); setSpec(null);
      if (quoteId) { setText(""); router.refresh(); setBusy(false); } else router.push(`/quotes/${j.id}`);
    } catch { setErr("Could not reach the app. Try again."); setBusy(false); }
  };
  return (
    <div className="space-y-2">
      {needs.length > 0 && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <div className="font-semibold">Before I make it, I need to know:</div>
          <ul className="mt-1 space-y-1.5">
            {needs.map((n) => (
              <li key={n.q}>{n.q}
                {n.options && <span className="ml-2 inline-flex flex-wrap gap-1.5">{n.options.map((o) => <button key={o} type="button" disabled={busy} onClick={() => go(`${n.q.split(":")[0]}: coating ${o}`)} className="rounded-full border border-amber-400 bg-white px-2.5 py-0.5 text-xs font-semibold hover:bg-amber-100">{o}</button>)}</span>}
              </li>
            ))}
          </ul>
          <div className="mt-1 text-xs text-amber-800">Type the answers below (one message is fine) and press Continue. You can also add or change anything else in the same message.</div>
        </div>
      )}
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={needs.length || quoteId ? 2 : 6} placeholder={needs.length ? "Your answers, e.g. size 600 x 3180, coating Ash Mate" : placeholder} disabled={busy}
        className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-[14px] leading-relaxed focus:border-red-400 focus:outline-none" />
      <div className="flex items-center gap-3">
        <button type="button" onClick={() => go()} disabled={busy || text.trim().length < (needs.length ? 2 : 8)} className="rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white enabled:hover:bg-red-700 disabled:opacity-40">{busy ? "Working…" : needs.length ? "Continue" : button}</button>
        {busy && <span className="text-xs text-stone-500">Reading it and pricing from your rate card, about 10 seconds.</span>}
        {err && <span className="text-sm font-medium text-red-700">{err}</span>}
      </div>
    </div>
  );
}
