"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

/** A quotation someone wrote in Word: upload it and it is made again in our format (their rollers and rates, our template, the right number). */
export default function QuoteFromFile({ enquiryId, quoteId }: { enquiryId: number | null; quoteId?: number | null }) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<{ id: number; quoteNo: string; notes: string[] } | null>(null);
  const go = async () => {
    const file = ref.current?.files?.[0]; if (!file) { setErr("Choose the Word or PDF file first."); return; }
    setBusy(true); setErr(""); setDone(null);
    const f = new FormData(); f.set("file", file); if (enquiryId) f.set("enquiryId", String(enquiryId)); if (quoteId) f.set("quoteId", String(quoteId));
    try {
      const r = await fetch("/api/quote-from-file", { method: "POST", body: f }); const j = await r.json();
      if (!r.ok) setErr(j.error ?? "That did not work."); else { setDone(j); router.refresh(); }
    } catch { setErr("The connection dropped. Try again."); }
    setBusy(false);
  };
  return (
    <section className="mb-4 rounded-xl border-2 border-red-200 bg-red-50/50 p-3">
      <h2 className="text-[14px] font-bold text-stone-900">Quotation written in Word? Make it in our format</h2>
      <p className="mt-0.5 text-[12px] text-stone-600">Upload the Word (or PDF) quotation a colleague made. The rollers, sizes, quantities, rates and the quotation number are taken from it; the letterhead, wording and layout are our template. You check the result before it goes anywhere.</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <input ref={ref} type="file" accept=".docx,.pdf" className="text-[12px]" />
        <button type="button" onClick={go} disabled={busy} className="rounded-md bg-red-700 px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-50">{busy ? "Reading and making it… (about a minute)" : "Make it in our format"}</button>
      </div>
      {err ? <p className="mt-2 text-[12px] font-medium text-red-700">{err}</p> : null}
      {done ? (
        <div className="mt-2 rounded-md border border-emerald-300 bg-emerald-50 p-2 text-[12px]">
          <b>Made: {done.quoteNo}</b> — <a className="font-semibold underline" href={`/quotes/${done.id}`}>open it to check</a> · <a className="underline" href={`/quotes/${done.id}/pdf`} target="_blank">see the PDF</a>
          {done.notes.length ? <ul className="mt-1 list-disc pl-4 text-amber-800">{done.notes.map((n, i) => <li key={i}>{n}</li>)}</ul> : null}
        </div>
      ) : null}
    </section>
  );
}
