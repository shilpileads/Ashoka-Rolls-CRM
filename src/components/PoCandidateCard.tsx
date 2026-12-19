"use client";
// An enquiry that may be the one a PO belongs to: its journey in one line and the rate of every roller on each quotation and PI.
// A figure that is on the PO too is green.
import { Fragment } from "react";
import { compare, docName, matrix, sameRate, score, sizeOnPo, type Candidate, type Comparison, type WantLine } from "@/lib/poCandidate";

const day = (d: string | null) => (d ? new Date(d).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "2-digit" }) : "no date");
const rs = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

function Step({ done, label, date, href, note }: { done: boolean; label: string; date?: string | null; href?: string | null; note?: string }) {
  const body = (
    <>
      <span className="block font-semibold">{label}</span>
      <span className="block text-[11px] opacity-80">{done ? day(date ?? null) : "—"}{note ? ` · ${note}` : ""}</span>
    </>
  );
  const cls = `block rounded-md border px-2 py-1 text-[12px] leading-tight ${done ? "border-emerald-300 bg-emerald-50 text-emerald-950" : "border-dashed border-stone-300 text-stone-500"}`;
  return href ? <a href={href} target="_blank" rel="noreferrer" title="Open it" className={cls + " underline-offset-2 hover:underline"}>{body}</a> : <span className={cls}>{body}</span>;
}

const RESULT = { same: ["✓ Same", "bg-emerald-100 text-emerald-900"], differs: ["✗ Differs", "bg-red-100 text-red-800"], po_blank: ["Not on the PO", "text-stone-500"], doc_blank: ["Nothing to compare", "text-stone-500"] } as const;

/** Our quotation / PI beside the PO, one point on each row. */
function Compare({ cmp }: { cmp: Comparison }) {
  const th = "px-3 py-1.5 text-left text-[11px] font-extrabold uppercase tracking-wide text-stone-700";
  return (
    <div className="mt-3">
      <div className={`mb-2 rounded-lg px-3 py-2 text-[13.5px] font-semibold ${cmp.differs.length || cmp.notOnPo.length ? "bg-amber-100 text-amber-950" : "bg-emerald-100 text-emerald-900"}`}>
        {cmp.differs.length ? `The PO is not the same in: ${cmp.differs.join(", ")}.` : cmp.notOnPo.length ? "What is on the PO matches, but something quoted is not on it." : "The PO matches in every point it gives."}
      </div>
      <div className="overflow-x-auto rounded-lg border border-stone-300">
        <table className="w-full text-[13.5px] text-stone-950">
          <thead>
            <tr className="border-b border-stone-300 bg-stone-100">
              <th className={th}>Point</th>
              {cmp.docs.map((d) => <th key={d.key} className={th}>Our {docName(d)}</th>)}
              <th className={th + " bg-sky-100"}>On this PO</th>
              <th className={th}>Result</th>
            </tr>
          </thead>
          <tbody>
            {cmp.lines.map((l, n) => (
              <Fragment key={n}>
                {l.title ? <tr><td colSpan={cmp.docs.length + 3} className="bg-stone-800 px-3 py-1 text-[11px] font-bold uppercase tracking-wide text-white">{l.title}</td></tr> : null}
                {l.fields.map((f) => (
                  <tr key={f.label} className={`border-b border-stone-200 last:border-b-0 ${f.verdict === "differs" ? "bg-red-50" : ""}`}>
                    <td className="px-3 py-1.5 font-semibold">{f.label}</td>
                    {f.docs.map((v, k) => <td key={k} className="px-3 py-1.5 tabular-nums">{v}</td>)}
                    <td className={`px-3 py-1.5 font-semibold tabular-nums ${f.verdict === "differs" ? "" : "bg-sky-50"}`}>{f.po}</td>
                    <td className="px-3 py-1.5"><span className={`whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-bold ${RESULT[f.verdict][1]}`}>{RESULT[f.verdict][0]}</span></td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {cmp.notOnPo.length ? <div className="mt-1.5 text-[12.5px] font-semibold text-amber-800">Not on the PO: {cmp.notOnPo.join(" · ")}</div> : null}
      <div className="mt-1.5 text-[12px] text-stone-600">If something under &ldquo;On this PO&rdquo; was read wrongly, correct it in &ldquo;What was ordered&rdquo; below; this table follows.</div>
    </div>
  );
}

export default function PoCandidateCard({ c, want, why, picked, other, onPick }: { c: Candidate; want: WantLine[]; why?: string; picked?: boolean; other?: boolean; onPick?: () => void }) {
  const s = score(want, c), rows = matrix(c);
  const beside = picked ? compare(want, c) : null;   // the chosen order: point by point against the PO
  const quotes = c.docs.filter((d) => d.kind === "quote"), pis = c.docs.filter((d) => d.kind === "pi");
  const chip = (ok: boolean, text: string) => <span className={`rounded-full px-2 py-0.5 text-[11.5px] font-bold ${ok ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-950"}`}>{text}</span>;
  return (
    <div className={`rounded-xl border bg-white p-3 ${picked ? "border-emerald-500 ring-2 ring-emerald-200" : "border-stone-300"}`}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1">
          <div className="text-[15px] font-semibold text-stone-950">{c.company}{other ? <span className="ml-2 text-[12px] font-semibold text-amber-800">a different company</span> : null}</div>
          <div className="text-[12.5px] text-stone-700">Enquiry {day(c.date)} · {c.work}{c.ref ? ` · client ref ${c.ref}` : ""}</div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {!beside && s.ratesOf ? chip(s.rates === s.ratesOf, s.rates === s.ratesOf ? `Rate matches${s.on.length ? `: ${s.on[s.on.length - 1]}` : ""}` : s.rates ? `Rate matches ${s.rates} of ${s.ratesOf}` : "Rate differs") : null}
          {!beside && s.sizesOf ? chip(s.sizes === s.sizesOf, s.sizes === s.sizesOf ? "Size matches" : s.sizes ? `Size matches ${s.sizes} of ${s.sizesOf}` : "Size differs") : null}
          {onPick ? <button type="button" onClick={onPick} className="rounded-md bg-red-600 px-3 py-1.5 text-[12.5px] font-semibold text-white hover:bg-red-700">This is the one</button> : null}
        </div>
      </div>

      <div className="mt-2 flex flex-wrap items-stretch gap-1.5">
        <Step done label="Enquiry" date={c.date} href={`/enquiries/${c.id}`} />
        {quotes.length ? quotes.map((d) => <Step key={d.key} done label={docName(d)} date={d.date} href={d.href} note={d.sent ? "sent" : undefined} />) : <Step done={false} label="Quotation" />}
        {pis.length ? pis.map((d) => <Step key={d.key} done label={docName(d)} date={d.date} href={d.href} note={d.sent ? "sent" : undefined} />) : <Step done={false} label="PI" />}
        {c.challans.map((x, i) => <Step key={"c" + i} done label={`Challan ${x.no ?? ""}`} date={x.date} href={x.href} />)}
        {c.pos.length ? c.pos.map((x, i) => <Step key={"o" + i} done label={`PO ${x.no ?? ""}`} date={x.date} href={x.href} />) : <Step done={false} label="PO" />}
      </div>
      {c.pos.length ? <div className="mt-1.5 text-[12px] font-semibold text-amber-800">This enquiry already has a PO saved. Check that this is not the same one.</div> : null}

      {beside ? <Compare cmp={beside} /> : null}
      {!beside && rows.length ? (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-[12.5px] text-stone-950">
            <thead>
              <tr className="border-b border-stone-300 text-left text-[10.5px] uppercase tracking-wide text-stone-600">
                <th className="py-1 pr-3">Roller</th><th className="pr-3">Dia × FL</th><th className="pr-3">Qty</th>
                {c.docs.map((d) => <th key={d.key} className="whitespace-nowrap pr-3 text-right">{docName(d)}<span className="block font-normal normal-case">rate each</span></th>)}
                {c.docs.length === 0 ? <th>Rate</th> : null}
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 30).map((r, i) => {
                const latest = [...c.docs].reverse().map((d) => r.cells[d.key]).find(Boolean) ?? r.line;
                return (
                  <tr key={i} className="border-b border-stone-100 last:border-b-0">
                    <td className="py-1 pr-3 font-medium">{r.line.roller}{latest.work ? <span className="font-normal text-stone-600"> · {latest.work}</span> : null}</td>
                    <td className={`whitespace-nowrap pr-3 tabular-nums ${sizeOnPo(want, r.line) ? "font-semibold text-emerald-800" : ""}`}>{r.line.dia ?? "—"} × {r.line.fl ?? "—"}</td>
                    <td className="pr-3 tabular-nums">{latest.qty}</td>
                    {c.docs.map((d) => {
                      const l = r.cells[d.key];
                      return <td key={d.key} className="whitespace-nowrap pr-3 text-right tabular-nums">{l?.rate != null ? <span className={sameRate(want, l) ? "rounded bg-emerald-100 px-1.5 py-0.5 font-bold text-emerald-900" : ""}>{rs(l.rate)}</span> : <span className="text-stone-400">—</span>}</td>;
                    })}
                    {c.docs.length === 0 ? <td className="text-stone-500">not quoted</td> : null}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
      {c.docs.some((d) => !d.lines.length && d.total) ? <div className="mt-1 text-[11.5px] text-stone-600">No rate per roller saved for {c.docs.filter((d) => !d.lines.length && d.total).map((d) => `${docName(d)} (total ${rs(d.total!)})`).join(", ")}: open it to check.</div> : null}
      {why && !beside ? <div className="mt-1.5 text-[12px] text-stone-600">Why suggested: {why}</div> : null}
    </div>
  );
}
