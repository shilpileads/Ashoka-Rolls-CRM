"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import UploadQuote from "@/components/UploadQuote";

/** One upload for a quotation made outside the app. Choose the file, then choose: make it again in our format (letterhead, wording, number), or keep it exactly as it is. */
export default function QuoteUploadFlow({ managers, presetEnquiry, quoteId }: { managers: { id: number; name: string }[]; presetEnquiry: number | null; quoteId: number | null }) {
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<"ask" | "asis">("ask");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState<{ id: number; quoteNo: string; notes: string[] } | null>(null);
  const canFormat = !!file && /\.(docx|pdf)$/i.test(file.name);
  const format = async () => {
    if (!file) return;
    setBusy(true); setErr(""); setDone(null);
    const f = new FormData(); f.set("file", file); if (presetEnquiry) f.set("enquiryId", String(presetEnquiry)); if (quoteId) f.set("quoteId", String(quoteId));
    try {
      const r = await fetch("/api/quote-from-file", { method: "POST", body: f }); const j = await r.json();
      if (!r.ok) setErr(j.error ?? "That did not work."); else { setDone(j); router.refresh(); }
    } catch { setErr("The connection dropped. Try again."); }
    setBusy(false);
  };
  if (file && mode === "asis") return <UploadQuote managers={managers} presetEnquiry={presetEnquiry} initialFile={file} />;
  return (
    <div className="max-w-3xl space-y-3">
      <div className="rounded-lg border border-stone-300 bg-white p-4">
        <div className="mb-2 text-[14px] font-semibold">1. Choose the quotation file</div>
        <input type="file" accept=".pdf,.docx,.xlsx,image/*" disabled={busy} onChange={(e) => { setFile(e.target.files?.[0] ?? null); setDone(null); setErr(""); }} className="w-full rounded-md border border-stone-300 bg-white px-2 py-1.5 text-[13px]" />
      </div>
      {file ? (
        <div className="rounded-lg border-2 border-red-200 bg-red-50/50 p-4">
          <div className="text-[14px] font-semibold">2. What should we do with it?</div>
          <div className="mt-3 flex flex-wrap gap-3">
            {canFormat ? (
              <div className="max-w-xs">
                <button type="button" onClick={format} disabled={busy} className="rounded-md bg-red-700 px-3 py-2 text-[13px] font-semibold text-white disabled:opacity-50">{busy ? "Reading and making it… (about a minute)" : "Make it in our format"}</button>
                <p className="mt-1 text-[12px] text-stone-600">Rollers, sizes, rates and the number are taken from it; the letterhead, wording and layout are ours.</p>
              </div>
            ) : null}
            <div className="max-w-xs">
              <button type="button" onClick={() => setMode("asis")} disabled={busy} className="rounded-md border-2 border-stone-700 bg-white px-3 py-2 text-[13px] font-semibold text-stone-900 disabled:opacity-50">Save it as it is</button>
              <p className="mt-1 text-[12px] text-stone-600">The file is kept exactly as it was made; you check the number, date and price read from it.</p>
            </div>
          </div>
          {err ? <p className="mt-2 text-[12px] font-medium text-red-700">{err}</p> : null}
          {done ? (
            <div className="mt-3 rounded-md border border-emerald-300 bg-emerald-50 p-2 text-[12px]">
              <b>Made: {done.quoteNo}</b> — <a className="font-semibold underline" href={`/quotes/${done.id}`}>open it to check</a> · <a className="underline" href={`/quotes/${done.id}/pdf`} target="_blank">see the PDF</a>
              {done.notes.length ? <ul className="mt-1 list-disc pl-4 text-amber-800">{done.notes.map((n, i) => <li key={i}>{n}</li>)}</ul> : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
