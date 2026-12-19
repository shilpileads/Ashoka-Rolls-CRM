import Link from "@/components/NoPrefetchLink";
import type { ReactNode } from "react";
import { short } from "./ui";
import ResizableTable from "./ResizableTable";

/** One roller line of an order: what is being made or done, its size, how many, and the rate for one. */
export interface OrderLine { work: string; roller: string; size?: string; qty: number | null; rate: number | null }
export interface Journey {
  enquiry: { id: number; label: string; date: string | null };
  quote: { id: number; no: string } | null; po: { id: number; no: string } | null; pi: { id: number; no: string } | null;
  challan: { no: string; href: string } | null; invoice: string | null;
}
export interface OrderRow {
  key: string | number; date: string | null; dateNote?: string; number: string | null; numberHref: string; numberNote?: string;
  company: { id: number; name: string }; pills?: ReactNode; lines: OrderLine[]; basic: number | null; gross: number | null; cur?: string | null;
  journey: Journey; actions: ReactNode; below?: ReactNode;
}

const TH = "px-2.5 py-2.5 text-left align-bottom text-[10.5px] font-extrabold uppercase leading-tight tracking-wide text-stone-950";
const TD = "px-2.5 py-2.5 align-top text-[13px] text-stone-900";
const LINK = "font-semibold text-red-700 underline-offset-2 hover:underline";
const NONE = <span className="text-stone-400">—</span>;
const ADD = "whitespace-nowrap rounded border border-dashed border-stone-400 px-1.5 py-0.5 text-[11.5px] font-semibold text-stone-700 hover:border-red-500 hover:text-red-700";
/** Starting widths in pixels, in column order (company only when shown); the buttons column is last. People can drag them wider or narrower. */
const WIDTHS = (kind: "PO" | "PI", showCompany: boolean) => [110, 150, ...(showCompany ? [190] : []), 110, 190, 60, 120, 130, 130, 170, 150, 150, 170, 120, 110, kind === "PI" ? 340 : 240];

export const strip = (n: string | null | undefined) => (n ?? "").replace(/^ARLLP\/[^/]+\/\d{4}-\d{2}\//, "").replace(/\s*\(outside app.*$/i, "");
const money = (v: number | null | undefined, cur?: string | null) => (v == null ? null : `${cur && cur !== "INR" ? cur + " " : "₹ "}${Math.round(v).toLocaleString("en-IN")}`);
const qtyText = (v: number | null) => (v == null ? "" : v.toLocaleString("en-IN", { maximumFractionDigits: 2 }));

/** The same table for the PI and the PO folder, so the columns line up: date, number, company, what was ordered, quantity, rate, amounts, then the journey (enquiry, quotation, PO, PI, challan, invoice), then the buttons. */
export default function OrderTable({ kind, rows, showCompany = true }: { kind: "PO" | "PI"; rows: OrderRow[]; showCompany?: boolean }) {
  const widths = WIDTHS(kind, showCompany);
  const n = widths.length;
  return (
    <ResizableTable id={`${kind}${showCompany ? "" : "-nocompany"}`}>
    <div className="overflow-x-auto rounded-xl border border-stone-300 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.06)]">
      <table className="border-collapse" style={{ tableLayout: "fixed", width: widths.reduce((t, x) => t + x, 0) }}>
        <colgroup>{widths.map((w, i) => <col key={i} style={{ width: `${w}px` }} />)}</colgroup>
        <thead>
          <tr className="border-b border-red-200 bg-red-50">
            <th className={TH}>{kind} date</th><th className={TH}>{kind} number</th>{showCompany ? <th className={TH}>Company</th> : null}
            <th className={TH}>Type of work</th><th className={TH}>Type of roller</th><th className={`${TH} text-right`}>Qty</th><th className={`${TH} text-right`}>Rate per roller</th>
            <th className={`${TH} text-right`}>Amount without tax</th><th className={`${TH} text-right`}>Amount with tax</th>
            <th className={`${TH} border-l border-red-200`}>Enquiry</th><th className={TH}>Quotation</th><th className={TH}>PO</th><th className={TH}>PI</th><th className={TH}>Challan</th><th className={TH}>Invoice</th>
            <th className={`${TH} border-l border-red-200`} />
          </tr>
        </thead>
        {rows.map((r) => {
          const lines = r.lines.length ? r.lines : [{ work: "", roller: "", qty: null, rate: null } as OrderLine];
          const span = lines.length, j = r.journey;
          return (
            <tbody key={r.key} className="border-t border-stone-300 hover:bg-stone-50">
              {lines.map((l, i) => (
                <tr key={i} className={i ? "border-t border-dashed border-stone-200" : ""}>
                  {i === 0 ? (
                    <>
                      <td rowSpan={span} className={`${TD} whitespace-nowrap`}>{short(r.date) || NONE}{r.dateNote ? <div className="text-[11px] text-stone-500">{r.dateNote}</div> : null}</td>
                      <td rowSpan={span} className={`${TD} font-semibold`}>
                        <Link href={r.numberHref} className="break-all underline-offset-2 hover:text-red-700 hover:underline">{r.number ? strip(r.number) : <span className="font-normal text-stone-500">no number</span>}</Link>
                        {r.numberNote ? <div className="text-[11px] font-normal text-stone-500">{r.numberNote}</div> : null}
                      </td>
                      {showCompany ? <td rowSpan={span} className={`${TD} min-w-[11rem]`}><Link href={`/desk/companies/${r.company.id}`} className="font-semibold hover:text-red-700">{r.company.name}</Link>{r.pills ? <div className="mt-1 flex flex-wrap gap-1">{r.pills}</div> : null}</td> : null}
                    </>
                  ) : null}
                  <td className={TD}>{l.work || NONE}</td>
                  <td className={`${TD} min-w-[10rem]`}>{l.roller || NONE}{l.size ? <div className="text-[12px] text-stone-600">{l.size}</div> : null}</td>
                  <td className={`${TD} text-right tabular-nums`}>{l.qty != null ? qtyText(l.qty) : NONE}</td>
                  <td className={`${TD} whitespace-nowrap text-right tabular-nums`}>{money(l.rate, r.cur) ?? NONE}</td>
                  {i === 0 ? (
                    <>
                      <td rowSpan={span} className={`${TD} whitespace-nowrap text-right tabular-nums`}>{money(r.basic, r.cur) ?? NONE}</td>
                      <td rowSpan={span} className={`${TD} whitespace-nowrap text-right font-semibold tabular-nums`}>{money(r.gross, r.cur) ?? NONE}</td>
                      <td rowSpan={span} className={`${TD} min-w-[9rem] border-l border-stone-200`}><Link href={`/enquiries/${j.enquiry.id}`} className={LINK}>{j.enquiry.label || "Enquiry"}</Link>{j.enquiry.date ? <div className="text-[11.5px] text-stone-600">{short(j.enquiry.date)}</div> : null}</td>
                      <td rowSpan={span} className={TD}>{j.quote ? <Link href={`/quotes/${j.quote.id}`} className={LINK}>{j.quote.no}</Link> : <span className="flex flex-col items-start gap-1"><Link href={`/quotes/upload?enquiry=${j.enquiry.id}`} className={ADD}>+ upload</Link><Link href={`/enquiries/${j.enquiry.id}/quote`} className={ADD}>+ make</Link></span>}</td>
                      <td rowSpan={span} className={TD}>{j.po ? <Link href={`/po/${j.po.id}`} className={LINK}>{j.po.no}</Link> : <Link href={`/po/new?enquiry=${j.enquiry.id}`} className={ADD}>+ upload</Link>}</td>
                      <td rowSpan={span} className={TD}>{j.pi ? <Link href={`/pi/${j.pi.id}`} className={LINK}>{strip(j.pi.no)}</Link> : <span className="flex flex-col items-start gap-1"><Link href={`/desk/pi/new?mode=upload&enquiry=${j.enquiry.id}`} className={ADD}>+ upload</Link><Link href={`/pi/new?enquiry=${j.enquiry.id}`} className={ADD}>+ make</Link></span>}</td>
                      <td rowSpan={span} className={TD}>{j.challan ? <Link href={j.challan.href} className={LINK}>{j.challan.no}</Link> : <Link href={`/desk/challan/new?enquiry=${j.enquiry.id}`} className={ADD}>+ upload</Link>}</td>
                      <td rowSpan={span} className={TD}>{j.invoice ?? <Link href={`/invoices/new?enquiry=${j.enquiry.id}`} className={ADD}>+ upload</Link>}</td>
                      <td rowSpan={span} className={`${TD} border-l border-stone-200 text-right`}><span className="inline-flex flex-nowrap items-center justify-end gap-1.5 whitespace-nowrap">{r.actions}</span></td>
                    </>
                  ) : null}
                </tr>
              ))}
              {r.below ? <tr><td colSpan={n} className="border-t border-stone-200 bg-stone-50 px-3 py-2">{r.below}</td></tr> : null}
            </tbody>
          );
        })}
      </table>
    </div>
    </ResizableTable>
  );
}
