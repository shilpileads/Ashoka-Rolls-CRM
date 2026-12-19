"use client";
import { useState } from "react";
import { shareQuote } from "@/lib/actions";

interface Person { key: "md" | "mgr"; label: string; phone: string | null }

const wa = (phone: string, text: string) => {
  let d = phone.replace(/\D/g, "");
  if (d.length === 10) d = "91" + d;
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
};

/** Opens WhatsApp (phone or web) with the message typed for the MD and the sales manager, and records that it was sent. The PDF is attached by hand. */
export default function ShareBar({ quoteId, quoteNo, client, summary, people }: { quoteId: number; quoteNo: string; client: string; summary: string; people: Person[] }) {
  const [next, setNext] = useState<{ label: string; url: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const text = (p: Person) => {
    const origin = typeof window !== "undefined" ? window.location.origin : "";
    return p.key === "md"
      ? `Quotation ${quoteNo} for ${client}\n${summary}\nPlease approve (reply OK). Details: ${origin}/quotes/${quoteId}`
      : `Quotation ${quoteNo} for ${client}\n${summary}\nPlease keep it ready; it goes to the client once the MD approves. Details: ${origin}/quotes/${quoteId}`;
  };
  const go = async (keys: ("md" | "mgr")[]) => {
    const who = people.filter((p) => keys.includes(p.key) && p.phone);
    if (!who.length) return;
    setBusy(true);
    await shareQuote(quoteId, who.map((p) => p.key));
    const [first, ...rest] = who;
    window.open(wa(first.phone!, text(first)), "_blank");
    setNext(rest.length ? { label: rest[0].label, url: wa(rest[0].phone!, text(rest[0])) } : null);
    setBusy(false);
  };
  const have = people.filter((p) => p.phone);
  const btn = "rounded-md px-3.5 py-1.5 text-sm font-medium disabled:opacity-40";
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-emerald-900">Send on WhatsApp</span>
        {have.length > 1 && <button type="button" disabled={busy} onClick={() => go(["md", "mgr"])} className={btn + " bg-emerald-600 text-white hover:bg-emerald-700"}>MD + sales manager</button>}
        {have.map((p) => <button key={p.key} type="button" disabled={busy} onClick={() => go([p.key])} className={btn + " border border-emerald-300 bg-white text-emerald-900 hover:bg-emerald-50"}>{p.label} only</button>)}
        <a href={`/quotes/${quoteId}/pdf?dl=1`} download className={btn + " border border-stone-300 bg-white hover:bg-stone-50"}>Download PDF to attach</a>
      </div>
      {next && <div className="mt-2 text-sm">Opened the first chat. <a href={next.url} target="_blank" onClick={() => setNext(null)} className="font-semibold text-emerald-800 underline">Now open {next.label}&rsquo;s chat →</a></div>}
      <div className="mt-1 text-[11px] text-stone-500">Opens WhatsApp with the message typed. Attach the PDF yourself, then press send. Pressing a button here also records it in the journey.</div>
    </div>
  );
}
