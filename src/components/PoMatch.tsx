"use client";
// "This PO is for": every order it could belong to, saying what it matches (quotation, PI or enquiry only), with its journey
// and everything side by side in columns: enquiry, quotation, PI, any PO already there, and the PO being uploaded.
import { useEffect, useState } from "react";
import JourneyStrip from "@/components/JourneyStrip";
import { Compare, JourneyTable, type CmpCol, type CmpRow } from "@/components/desk/PiCompare";
import { docButton, DocView, type Doc } from "@/components/desk/DocView";
import { docName, sameRate, sameSize, score, type Candidate, type WantLine } from "@/lib/poCandidate";
import type { OrderDetail } from "@/lib/piTypes";

export interface PoOption { id: number; company: string; label: string; why?: string; other?: boolean; named?: boolean; holds?: boolean }
export interface ThisPo { quoteRef: string; company: string; gst: number; no: string; date: string; rows: CmpRow[]; value: number; payment: string; delivery: string }

const rs = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const day = (d: string) => (/^\d{4}-\d{2}-\d{2}/.test(d) ? new Date(d.slice(0, 10) + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : d);
const sum = (r: CmpRow[]) => r.reduce((a, l) => a + l.qty * l.rate, 0);
const uniq = (v: string[]) => [...new Set(v)].slice(0, 3).join(", ");

interface Check { label: string; po: string; app: string; ok: boolean | null }
const words = (v: string) => v.toLowerCase().replace(/\b(new|roll|roller|rolls)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
const kind = (v: string) => v.toLowerCase().replace(/re-?coat\w*/g, "recoating").replace(/[^a-z]+/g, "");
const percents = (v: string) => (v.match(/\d+(\.\d+)?\s*%/g) ?? []).map((x) => parseFloat(x)).sort().join(",");
/** Payment terms are only marked same when the words are, and different when the percentages are. */
const terms = (a: string, b: string): boolean | null => (!a || !b ? null : words(a) === words(b) ? true : percents(a) && percents(b) && percents(a) !== percents(b) ? false : null);

/** Company, quotation number, then every roller's size, quantity and rate: what the PO says beside what this order holds. */
function checks(o: PoOption, po: ThisPo, want: WantLine[], c: Candidate | undefined, d: OrderDetail | undefined): Check[] {
  const out: Check[] = [{ label: "Company", po: po.company || "—", app: o.company, ok: po.company ? !o.other : null }];
  const qno = d?.quote?.no ?? "";
  out.push({ label: "Quotation", po: po.quoteRef || "not named", app: qno ? `Quotation ${qno}` : "no quotation", ok: po.quoteRef ? !!o.named : null });
  const docLines = c?.docs.flatMap((x) => x.lines) ?? [];
  const all = [...docLines, ...(c?.rolls ?? [])];
  want.slice(0, 6).forEach((w, i) => {
    const n = want.length > 1 ? ` (roller ${i + 1})` : "";
    const same = all.find((l) => sameSize(w, l)), priced = docLines.find((l) => sameRate([w], l));
    const named = same ?? priced;
    if (w.roller) out.push({ label: "Roller" + n, po: w.roller, app: named?.roller || uniq(all.map((l) => l.roller).filter(Boolean)) || "—", ok: named?.roller ? words(named.roller).includes(words(w.roller)) || words(w.roller).includes(words(named.roller)) : null });
    if (w.work) out.push({ label: "Work" + n, po: w.work, app: d?.enquiry.work || "—", ok: d?.enquiry.work ? (w.work === "New roll" ? kind(d.enquiry.work).includes("newroll") : kind(d.enquiry.work).includes(kind(w.work))) : null });
    if (w.dia && w.fl) out.push({ label: "Size" + n, po: `${w.dia} × ${w.fl} mm`, app: same ? `${same.dia} × ${same.fl} mm` : uniq(all.filter((l) => l.dia && l.fl).map((l) => `${l.dia} × ${l.fl}`)) || "no size recorded", ok: !!same });
    const line = priced ?? same;
    out.push({ label: "Qty" + n, po: String(w.qty || 1), app: line ? String(line.qty) : "—", ok: line ? line.qty === (w.qty || 1) : null });
    if (w.rate) out.push({ label: "Rate" + n, po: rs(w.rate), app: priced?.rate != null ? rs(priced.rate) : uniq(docLines.filter((l) => l.rate != null).map((l) => rs(l.rate!))) || "no rate in the app", ok: !!priced });
  });
  const basic = sum(po.rows), q = d?.quote;
  if (basic) out.push({ label: "Amount before tax", po: rs(basic), app: q?.subtotal ? rs(q.subtotal) : "no quotation amount", ok: q?.subtotal ? Math.abs(q.subtotal - basic) <= 1 : null });
  const gst = q?.subtotal && q.total ? Math.round((q.total / q.subtotal - 1) * 100) : null;
  out.push({ label: "GST", po: po.gst ? `${po.gst}%` : "—", app: gst != null ? `${gst}%` : "—", ok: gst != null && po.gst ? gst === po.gst : null });
  if (po.payment || q?.payment) out.push({ label: "Payment", po: po.payment || "—", app: q?.payment || "—", ok: terms(po.payment, q?.payment ?? "") });
  if (po.delivery || q?.delivery) out.push({ label: "Delivery", po: po.delivery ? day(po.delivery) : "—", app: q?.delivery || "—", ok: null });
  return out;
}

export default function PoMatch({ options, picked, onPick, want, po, cands }: {
  options: PoOption[]; picked: number | null; onPick: (id: number) => void; want: WantLine[]; po: ThisPo; cands: Record<number, Candidate>;
}) {
  const [details, setDetails] = useState<Record<number, OrderDetail>>({});
  const [open, setOpen] = useState<number | null>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const ids = options.map((o) => o.id).slice(0, 8);
  useEffect(() => {
    const missing = ids.filter((id) => !details[id]);
    if (!missing.length) return;
    void fetch(`/api/order-details?ids=${missing.join(",")}&po=${encodeURIComponent(po.no)}`).then((r) => r.json()).then((j: { details?: Record<number, OrderDetail> }) => setDetails((d) => ({ ...d, ...(j.details ?? {}) }))).catch(() => undefined);
  }, [ids.join(",")]);
  const shown = open ?? picked ?? ids[0] ?? null;
  const show = (x: Doc) => (x.type === "link" ? window.open(x.href, "_blank") : setDoc((c) => (c?.href === x.href ? null : x)));

  const columns = (d: OrderDetail): CmpCol[] => {
    const see = (g: string) => { const x = d.docs.find((y) => y.group === g); return x ? <button type="button" onClick={() => show(x)} className={docButton(doc?.href === x.href)}>View</button> : null; };
    const out: CmpCol[] = [{ key: "enq", title: "Enquiry", no: "", date: d.enquiry.date, status: [d.enquiry.work, d.enquiry.manager].filter(Boolean).join(" · "), rows: d.enquiry.rows, before: sum(d.enquiry.rows), total: 0, payment: "", delivery: "", see: see("enquiry") }];
    if (d.quote) out.push({ key: "quote", title: "Quotation", no: d.quote.no, date: d.quote.date, status: d.quote.sent ? "sent to client" : "not sent", rows: d.quote.lines, before: d.quote.subtotal, total: d.quote.total, payment: d.quote.payment, delivery: d.quote.delivery, see: see("quote") });
    if (d.piDoc) out.push({ key: "pidoc", title: "PI", no: d.piDoc.no, date: d.piDoc.date, status: "made", rows: d.piDoc.lines, before: sum(d.piDoc.lines), total: d.piDoc.total, payment: d.piDoc.terms, delivery: "", see: see("pi") });
    if (d.po) out.push({ key: "po", title: "PO already in app", no: d.po.no, date: d.po.date, status: "received", rows: d.po.lines, before: sum(d.po.lines), total: d.po.value ?? 0, payment: d.po.terms, delivery: d.po.delivery, see: see("po") });
    out.push({ key: "new", mark: true, title: "This PO (uploading)", no: po.no, date: po.date, status: "new", rows: po.rows, before: sum(po.rows), total: po.value || sum(po.rows) * 1.18, payment: po.payment, delivery: po.delivery });
    return out;
  };

  return (
    <div className="space-y-3">
      {options.map((o) => {
        const d = details[o.id], c = cands[o.id], on = picked === o.id, isOpen = shown === o.id;
        const s = c ? score(want, c) : null;
        const byRate = c && s?.rates ? c.docs.filter((x) => x.lines.some((l) => sameRate(want, l))).map(docName) : [];
        const good = o.named || o.holds || byRate.length > 0;
        const head = o.named ? "Matches: the PO names this quotation" : byRate.length ? `Matches ${byRate.join(", ")}` : o.holds ? "The enquiry made from this PO's mail" : s?.sizes ? "Same size, but the rate is not the same" : c ? "Does not match this PO" : o.label;
        const table = checks(o, po, want, c, d);
        return (
          <div key={o.id} className={`rounded-xl border-2 p-3 ${on ? "border-emerald-500" : "border-stone-200"}`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className={`text-[15px] font-bold ${good ? "text-emerald-900" : "text-stone-900"}`}>{head || o.label}</div>
                <div className="text-[13px] text-stone-700">{o.company}{o.other ? <b className="text-amber-800"> · a different company</b> : null}{d ? ` · ${d.enquiry.work} · enquiry ${day(d.enquiry.date)}` : ""}{o.why ? ` · ${o.why}` : ""}</div>
              </div>
              <div className="flex items-center gap-2">
                {!isOpen ? <button type="button" onClick={() => { setDoc(null); setOpen(o.id); }} className="rounded-md border border-stone-300 px-3 py-1.5 text-[13px] font-semibold hover:border-red-400">Compare</button> : null}
                {on ? <span className="rounded-md bg-emerald-600 px-3 py-1.5 text-[13px] font-bold text-white">✓ This one</span> : <button type="button" onClick={() => onPick(o.id)} className="rounded-md bg-red-600 px-3 py-1.5 text-[13px] font-bold text-white hover:bg-red-700">This is the one</button>}
              </div>
            </div>
            <table className="mt-2 w-full border-collapse text-[13px]">
              <thead><tr className="bg-stone-100 text-left text-[11.5px] uppercase tracking-wide text-stone-600"><th className="border border-stone-200 px-2 py-1">Check</th><th className="border border-stone-200 px-2 py-1">This PO</th><th className="border border-stone-200 px-2 py-1">In this order</th><th className="border border-stone-200 px-2 py-1 text-center">Same?</th></tr></thead>
              <tbody>{table.map((r) => <tr key={r.label} className={r.ok === false ? "bg-amber-50" : ""}><td className="border border-stone-200 px-2 py-1 font-semibold text-stone-700">{r.label}</td><td className="border border-stone-200 px-2 py-1">{r.po}</td><td className="border border-stone-200 px-2 py-1">{r.app}</td><td className={`border border-stone-200 px-2 py-1 text-center font-bold ${r.ok ? "text-emerald-700" : r.ok === false ? "text-red-700" : "text-stone-400"}`}>{r.ok ? "✓" : r.ok === false ? "✗" : "—"}</td></tr>)}</tbody>
            </table>
            {d?.journey.length ? <div className="mt-2">{isOpen ? <JourneyTable steps={d.journey} adding={{ po: "this PO" }} /> : <JourneyStrip steps={d.journey} />}</div> : null}
            {isOpen ? (d ? (
              <div className="mt-3 space-y-2">
                {d.docs.length ? <div className="flex flex-wrap items-center gap-2"><span className="text-[12px] font-bold uppercase tracking-wide text-stone-600">See the papers</span>{d.docs.map((x) => <button key={x.href} type="button" onClick={() => show(x)} className={docButton(doc?.href === x.href)}>{x.label}</button>)}</div> : null}
                {doc ? <DocView doc={doc} onClose={() => setDoc(null)} /> : null}
                <Compare cols={columns(d)} />
              </div>
            ) : <div className="mt-2 text-[12.5px] text-stone-600">Getting the papers of this order...</div>) : null}
          </div>
        );
      })}
    </div>
  );
}
