"use client";
import { useState } from "react";
import { DocView, docButton, type Doc } from "@/components/desk/DocView";
import JourneyStrip from "@/components/JourneyStrip";
import { Compare, JourneyTable, type CmpCol, type CmpRow } from "@/components/desk/PiCompare";
import type { OrderDetail, OrderRow, PiLinkOptions } from "@/lib/piTypes";

export type Match = PiLinkOptions & { company?: string; details?: Record<number, OrderDetail> };
export type Basis = "po" | "quote" | "files";
/** What the files just added say, as one column of the comparison. */
export interface Upload { kind: string; no: string; date: string; rows: CmpRow[]; declared: number; payment: string; value: number; see: Doc | null }

const rs = (v: number) => `Rs ${Math.round(v).toLocaleString("en-IN")}`;
const day = (d: string) => (/^\d{4}-\d{2}-\d{2}/.test(d) ? new Date(d.slice(0, 10) + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : d);
const chip = (on: boolean) => `rounded-full border px-2.5 py-0.5 text-[12px] font-bold ${on ? "border-emerald-600 bg-emerald-50 text-emerald-900" : "border-stone-300 bg-stone-50 text-stone-500"}`;

/** "This PI is for": each order the papers could belong to, first saying what it was matched with (PO, quotation or enquiry), then everything on it. */
export default function PiMatch({ match, upload, adding, pick, onPick, basis, onBasis, hasPoFile, poRows, reading, children }: {
  match: Match; upload: Upload | null; adding: Record<string, string>; pick: number | "new"; onPick: (p: number | "new") => void; basis: Basis; onBasis: (b: Basis) => void; hasPoFile: boolean; poRows: OrderRow[]; reading: boolean; children?: React.ReactNode;
}) {
  const [open, setOpen] = useState<Doc | null>(null);
  const show = (d: Doc) => (d.type === "link" ? window.open(d.href, "_blank") : setOpen((x) => (x?.href === d.href ? null : d)));
  const sum = (r: CmpRow[]) => r.reduce((a, l) => a + l.qty * l.rate, 0);
  const columns = (d: OrderDetail): CmpCol[] => {
    const see = (x?: Doc) => (x ? <button type="button" onClick={() => show(x)} className={docButton(open?.href === x.href)}>View</button> : null);
    const doc = (g: string) => d.docs.find((x) => x.group === g);
    const out: CmpCol[] = [{ key: "enq", title: "Enquiry", no: "", date: d.enquiry.date, status: [d.enquiry.work, d.enquiry.manager].filter(Boolean).join(" · "), rows: d.enquiry.rows, before: sum(d.enquiry.rows), total: 0, payment: "", delivery: "", see: see(doc("enquiry")) }];
    if (d.quote) out.push({ key: "quote", title: "Quotation", no: d.quote.no, date: d.quote.date, status: d.quote.sent ? "sent to client" : "not sent", rows: d.quote.lines, before: d.quote.subtotal, total: d.quote.total, payment: d.quote.payment, delivery: d.quote.delivery, see: see(doc("quote")) });
    if (d.po) out.push({ key: "po", title: "PO / job order", no: d.po.no, date: d.po.date, status: "received", rows: poRows, before: sum(poRows), total: d.po.value ?? 0, payment: d.po.terms, delivery: d.po.delivery, see: see(doc("po")) });
    if (upload) out.push({ key: "up", title: `Your upload: ${upload.kind}`, no: upload.no, date: upload.date, status: "just added", rows: upload.rows, before: sum(upload.rows), total: upload.value || sum(upload.rows) * 1.18, declared: upload.declared, payment: upload.payment, delivery: "", see: see(upload.see ?? undefined) });
    const from = basis === "po" ? poRows : basis === "quote" ? d.quote?.lines ?? [] : upload?.rows ?? [];
    out.push({ key: "pi", title: "PI being made", no: "new", date: new Date().toLocaleDateString("en-CA"), status: `prices from ${basis === "po" ? "the PO" : basis === "quote" ? "the quotation" : "this screen"}`, rows: from, before: sum(from), total: sum(from) * 1.18, payment: basis === "quote" ? d.quote?.payment ?? "" : basis === "po" ? d.po?.terms ?? "" : upload?.payment ?? "", delivery: "" });
    return out;
  };
  return (
    <div className="rounded-2xl border border-stone-300 bg-white p-4">
      <div className="text-[12px] font-bold uppercase tracking-wide text-stone-600">This PI is for</div>
      {match.suggested == null ? <div className="mt-1 text-[13px] font-semibold text-amber-900">None of these is a sure match. Choose the right one, or leave it as a new order.</div> : null}
      <div className="mt-2 space-y-3">
        {match.options.map((o) => {
          const d = match.details?.[o.enquiryId], on = pick === o.enquiryId;
          const withWhat = d?.po ? `PO ${d.po.no || "(no number)"}` : d?.quote ? `quotation ${d.quote.no}` : "the enquiry only";
          const poTotal = d?.po?.value ?? 0, gap = d?.quote && poTotal ? d.quote.total - poTotal : 0;
          return (
            <div key={o.enquiryId} className={`rounded-xl border-2 p-3 ${on ? "border-emerald-500" : "border-stone-200"}`}>
              <label className="flex cursor-pointer items-start gap-2">
                <input type="radio" name="pi-for" className="mt-1.5" checked={on} onChange={() => { setOpen(null); onPick(o.enquiryId); }} />
                <span className="flex-1">
                  <span className="block text-[15px] font-bold text-stone-900">Matched with {withWhat}</span>
                  <span className="block text-[13px] text-stone-700">{o.company} · {d?.enquiry.work ?? o.label} · {day(d?.enquiry.date ?? o.date)}{o.why ? ` · matched on ${o.why}` : ""}</span>
                  <span className="mt-1 flex flex-wrap gap-1.5">
                    <span className={chip(!!d?.po)}>{d?.po ? "✓ PO / job order" : "no PO"}</span>
                    <span className={chip(!!d?.quote)}>{d?.quote ? "✓ Quotation" : "no quotation"}</span>
                    <span className={chip(true)}>✓ Enquiry</span>
                    {d?.challan ? <span className={chip(true)}>✓ Challan {d.challan.no}</span> : null}
                    {d?.pi.length ? <span className="rounded-full border border-amber-500 bg-amber-50 px-2.5 py-0.5 text-[12px] font-bold text-amber-900">PI already made: {d.pi.join(", ")}</span> : null}
                  </span>
                </span>
              </label>
              {d?.journey.length ? <div className="mt-2 pl-6">{on ? <JourneyTable steps={d.journey} adding={adding} /> : <JourneyStrip steps={d.journey} />}</div> : null}
              {on && d ? (
                <div className="mt-3 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[12px] font-bold uppercase tracking-wide text-stone-600">See the papers</span>
                    {d.docs.map((x) => <button key={x.href} type="button" onClick={() => show(x)} className={docButton(open?.href === x.href)}>{x.label}</button>)}
                    {([["po", "PO"], ["quote", "Quotation"], ["pi", "PI"], ["challan", "Challan"], ["drawing", "Drawing"]] as const).filter(([g]) => !d.docs.some((x) => x.group === g)).map(([g, l]) => <span key={g} className="rounded-md border border-dashed border-stone-300 px-2.5 py-1 text-[12px] text-stone-400">{l}: no file</span>)}
                  </div>
                  {open ? <DocView doc={open} onClose={() => setOpen(null)} /> : null}
                  <Compare cols={columns(d)} />
                  {reading ? <div className="text-[12.5px] text-sky-900">Reading the prices from the PO file...</div> : d.po && !poRows.length ? <div className="text-[12.5px] text-stone-600">The PO's lines are not in the app.</div> : null}
                  {d.message ? <div className="whitespace-pre-line rounded border border-stone-200 bg-stone-50 px-2 py-1.5 text-[12.5px]"><b>What the client wrote: </b>{d.message}</div> : null}
                  {Math.abs(gap) > 1 ? <div className="rounded-lg border border-amber-500 bg-amber-50 px-3 py-2 text-[13px] font-semibold text-amber-950">The PO ({rs(poTotal)}) and the quotation ({rs(d.quote!.total)}) do not agree: a difference of {rs(Math.abs(gap))}. Check which price the PI should carry.</div> : null}
                  {!hasPoFile && (d.po || d.quote) ? (
                    <div className="rounded-lg border border-stone-300 px-3 py-2 text-[13px]">
                      <b>Take the PI rows and prices from:</b>
                      <div className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
                        {d.po ? <label className={`flex items-center gap-1.5 ${poRows.length ? "cursor-pointer" : "text-stone-400"}`}><input type="radio" name="pi-basis" disabled={!poRows.length} checked={basis === "po"} onChange={() => onBasis("po")} /> the PO</label> : null}
                        {d.quote ? <label className="flex cursor-pointer items-center gap-1.5"><input type="radio" name="pi-basis" checked={basis === "quote"} onChange={() => onBasis("quote")} /> the quotation</label> : null}
                        <label className="flex cursor-pointer items-center gap-1.5"><input type="radio" name="pi-basis" checked={basis === "files"} onChange={() => onBasis("files")} /> the rows below on this screen</label>
                      </div>
                    </div>
                  ) : null}
                  {children}
                </div>
              ) : null}
            </div>
          );
        })}
        <label className="flex cursor-pointer items-center gap-2 text-[13.5px] font-semibold"><input type="radio" name="pi-for" checked={pick === "new"} onChange={() => onPick("new")} /> A new order (none of these)</label>
      </div>
    </div>
  );
}
