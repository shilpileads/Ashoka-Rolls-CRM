import Link from "@/components/NoPrefetchLink";
import { notFound } from "next/navigation";
import { one, query } from "@/lib/db";
import { PageHead, fmtDate } from "@/components/ui";
import { totals } from "@/lib/docs";
import { docHref } from "@/lib/files";

export const dynamic = "force-dynamic";

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = await one<Record<string, any>>("SELECT i.*, i.invoice_date::text AS d, c.name AS client, c.id AS cid FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id JOIN clients c ON c.id=e.client_id WHERE i.id=$1", [parseInt(id, 10)]);
  if (!v) notFound();
  const lines = await query<{ description: string; hsn: string | null; qty: number; rate: number; per: string }>("SELECT description, hsn, qty, rate, per FROM invoice_lines WHERE invoice_id=$1 ORDER BY line_no", [v.id]);
  const t = totals(lines.map((l) => ({ qty: l.qty, rate: l.rate })), v.other_charges ?? 0, v.gst_pct ?? 18, !!v.interstate);
  const isCopy = (u: string | null) => !!u && /tally-invoices/i.test(u);
  const realPdf = v.pdf_url && !isCopy(v.pdf_url) ? docHref(v.pdf_url) : null;
  const tallyCopy = docHref(isCopy(v.pdf_url) ? v.pdf_url : v.tally_copy_url);
  const m = (x: number) => `Rs ${x.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  return (
    <>
      <div className="mb-1 text-[12px]"><Link href={`/enquiries/${v.enquiry_id}`} className="text-stone-600 hover:text-red-700">← {v.client}</Link></div>
      <PageHead title={`Tax invoice ${v.invoice_no ?? ""}`} sub={`${v.client} · ${fmtDate(v.d)}${v.challan_ref ? ` · ${v.challan_ref}` : ""}`}
        right={v.tally_guid && (realPdf || tallyCopy) ? <div className="flex flex-wrap gap-2">
          {realPdf ? <><a href={realPdf} target="_blank" className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700">Open the invoice PDF</a><a href={`${realPdf}&dl=1`} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-semibold hover:border-stone-600">Download</a></> : null}
          {tallyCopy ? <><a href={tallyCopy} target="_blank" className={realPdf ? "rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-semibold hover:border-stone-600" : "rounded-md bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700"}>Open the Tally invoice (from Tally data)</a><a href={`${tallyCopy}&dl=1`} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-semibold hover:border-stone-600">Download</a></> : null}
        </div> :<div className="flex gap-2"><a href={`/api/doc/invoice/${v.id}`} target="_blank" className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700">Open PDF</a><a href={`/api/doc/invoice/${v.id}/tally`} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-semibold hover:border-stone-600">Tally file</a></div>} />
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[{ l: "Basic", v: m(t.basic + (v.other_charges ?? 0)) }, { l: v.interstate ? "IGST" : "CGST + SGST", v: m(t.gst) }, { l: "Total", v: m(t.grand), t: "text-stone-950" }, { l: "In Tally", v: v.tally_guid ? "Yes" : "Not yet — import the Tally file", t: v.tally_guid ? "text-emerald-700" : "text-amber-700" }].map((x) => (
          <div key={x.l} className="rounded-xl border border-stone-300 bg-white px-4 py-2.5"><div className="text-[11px] font-bold uppercase tracking-wide text-stone-600">{x.l}</div><div className={`text-[15px] font-semibold ${x.t ?? "text-stone-900"}`}>{x.v}</div></div>
        ))}
      </div>
      <div className="overflow-hidden rounded-xl border border-stone-300 bg-white">
        <table className="w-full text-[13px]"><tbody>{lines.map((l, i) => (<tr key={i} className="border-t border-stone-100 first:border-0"><td className="px-3 py-2 align-top text-stone-500">{i + 1}</td><td className="px-2 py-2 whitespace-pre-line">{l.description}{l.hsn ? <span className="ml-2 text-[11px] text-stone-500">HSN {l.hsn}</span> : null}</td><td className="px-2 py-2 text-right tabular-nums">{l.qty} × {l.rate.toLocaleString("en-IN")}</td><td className="px-3 py-2 text-right font-semibold tabular-nums">{(l.qty * l.rate).toLocaleString("en-IN")}</td></tr>))}</tbody></table>
      </div>
      {v.tally_guid ? <p className="mt-3 text-[12px] text-black">This invoice came from Tally: the amounts above are the ones booked there. The app never writes into Tally.</p> : <p className="mt-3 text-[12px] text-stone-600">The Tally file is a voucher Vishal can import into Tally (Import &gt; Vouchers). The app never writes into Tally by itself.</p>}
    </>
  );
}
