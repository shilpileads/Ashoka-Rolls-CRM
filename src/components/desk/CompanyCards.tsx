import Link from "@/components/NoPrefetchLink";
import type { ReactNode } from "react";
import { deskCostings, deskEnquiries, deskInvoices, deskPis, deskQuotations, parseDF, STAGE_LABEL } from "@/lib/desk";
import { companyPayments } from "@/lib/deskJourney";
import { fmtDate } from "@/components/ui";

const sd = (d: string | null | undefined) => (d ? fmtDate(d.slice(0, 10)).replace(/ 20(\d\d)$/, " '$1") : "");
const inr = (v: number | null | undefined) => (v == null ? "" : "₹ " + Math.round(v).toLocaleString("en-IN"));
const noPrefix = (n: string) => n.replace(/^ARLLP\/[^/]+\/\d{4}-\d{2}\//, "").replace(/^ARLLP\/PI\//, "");
const ACT = "whitespace-nowrap text-[13px] font-semibold text-red-700 underline-offset-2 hover:underline";

/** A folder of the company as a card that opens and closes: its name, how many it holds, and its contents when opened. */
export function FolderCard({ title, count, summary, open, seeAll, children }: { title: string; count?: number | string; summary?: ReactNode; open?: boolean; seeAll?: string; children: ReactNode }) {
  return (
    <details open={open} className="group mb-3 rounded-2xl border border-stone-300 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.06)]">
      <summary className="flex cursor-pointer list-none items-center gap-3 rounded-2xl px-5 py-3.5 hover:bg-stone-50 [&::-webkit-details-marker]:hidden">
        <span className="text-[13px] text-stone-500 transition group-open:rotate-90">▶</span>
        <span className="text-[15px] font-semibold text-stone-900">{title}</span>
        {count !== undefined ? <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[12.5px] font-bold tabular-nums text-stone-800">{count}</span> : null}
        {summary ? <span className="ml-1 min-w-0 truncate text-[13px] text-stone-600">{summary}</span> : null}
        <span className="ml-auto text-[12px] font-semibold text-stone-500 group-open:hidden">Open</span>
        <span className="ml-auto hidden text-[12px] font-semibold text-stone-500 group-open:inline">Close</span>
      </summary>
      <div className="border-t border-stone-200 px-5 py-3">
        {children}
        {seeAll ? <div className="mt-2 text-right"><Link href={seeAll} className={ACT}>See all in this folder →</Link></div> : null}
      </div>
    </details>
  );
}

/** One line of a folder card: the name (opens it), the facts under it, the action words on the right. */
function Line({ title, href, doc, facts, tone, children }: { title: ReactNode; href?: string; doc?: string | null; facts?: ReactNode; tone?: string; children?: ReactNode }) {
  const cls = `text-[14px] font-semibold ${tone ?? "text-stone-900"} underline decoration-stone-300 underline-offset-2 hover:decoration-current`;
  return (
    <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 border-b border-stone-100 py-2.5 last:border-0">
      <div className="min-w-0 flex-1">
        {doc ? <a href={doc} target="_blank" rel="noreferrer" className={cls}>{title}</a> : href ? <Link href={href} className={cls}>{title}</Link> : <span className={`text-[14px] font-semibold ${tone ?? "text-stone-900"}`}>{title}</span>}
        {facts ? <div className="text-[12.5px] text-stone-600">{facts}</div> : null}
      </div>
      <div className="flex items-center gap-x-3">{children}</div>
    </div>
  );
}
const Act = ({ href, children }: { href: string; children: ReactNode }) => <Link href={href} className={ACT}>{children}</Link>;
const Empty = ({ children }: { children: ReactNode }) => <div className="py-2 text-[13.5px] text-stone-500">{children}</div>;

/** The company's folders, closed until opened: enquiries, costing sheets, quotations and revisions, PI, payments and tax invoices. */
export default async function CompanyCards({ id, counts }: { id: number; counts: { ne: number; nc: number; nq: number; npi: number; nti: number } }) {
  const f = { ...parseDF({}), company: id, n: 8 };
  const [enq, cost, quo, pis, invs, pays] = await Promise.all([deskEnquiries(f), deskCostings(f), deskQuotations(f), deskPis(f), deskInvoices(f), companyPayments(id, 8)]);
  const q = `?company=${id}`;
  return (
    <>
      <FolderCard title="Enquiries" count={counts.ne} seeAll={`/desk/enquiries${q}`}>
        {enq.length === 0 ? <Empty>No enquiries yet.</Empty> : enq.slice(0, 8).map((r) => (
          <Line key={r.id} title={r.rollers ?? "Roller not read yet"} href={`/enquiries/${r.id}`} facts={`${r.work} · ${sd(r.d)} · ${STAGE_LABEL[r.stage] ?? r.stage}`}>
            <Act href={`/enquiries/${r.id}#edit`}>Edit</Act>
          </Line>
        ))}
      </FolderCard>
      <FolderCard title="Costing sheets" count={counts.nc} seeAll={`/desk/costing${q}`}>
        {cost.length === 0 ? <Empty>No costing sheets yet.</Empty> : cost.slice(0, 8).map((r) => (
          <Line key={r.id} title={`${r.roller ?? "Roller"}${r.size ? ` ${r.size}` : ""}`} href={`/enquiries/${r.enquiry_id}/costing${r.roll_id ? `?roll=${r.roll_id}` : ""}`}
            facts={`${r.status === "approved" ? "Approved" : "Not approved yet"}${r.total != null ? ` · ${inr(r.total)} for one roller` : ""} · ${sd(r.u)}`} tone={r.status === "approved" ? "text-emerald-800" : undefined}>
            <Act href={`/enquiries/${r.enquiry_id}/costing${r.roll_id ? `?roll=${r.roll_id}` : ""}`}>Edit</Act>
          </Line>
        ))}
      </FolderCard>
      <FolderCard title="Quotations and revisions" count={counts.nq} seeAll={`/desk/quotations${q}`}>
        {quo.length === 0 ? <Empty>No quotations yet.</Empty> : quo.slice(0, 8).map(({ top: r, older }) => (
          <Line key={r.id} title={`${noPrefix(r.quote_no)}${r.revision > 0 ? ` · Revision ${r.revision}` : ""}${r.status === "sent" ? " · Sent" : r.status === "superseded" ? " · Old version" : " · Not sent yet"}`} doc={`/quotes/${r.id}/pdf`}
            facts={`${r.rollers ?? "Roller"} · ${sd(r.d)}${r.value ? ` · ${inr(r.value)}` : ""}${older.length ? ` · ${older.length} earlier version${older.length > 1 ? "s" : ""}` : ""}`}>
            {!["sent", "superseded"].includes(r.status) ? <Act href={`/enquiries/${r.enquiry_id}/quote?edit=${r.id}`}>Edit</Act> : null}
            <Act href={`/enquiries/${r.enquiry_id}/revise`}>Revise</Act>
            <Act href={`/quotes/upload?enquiry=${r.enquiry_id}`}>Upload</Act>
          </Line>
        ))}
      </FolderCard>
      <FolderCard title="PI" count={counts.npi} seeAll={`/desk/pi${q}`}>
        {pis.length === 0 ? <Empty>No PIs yet.</Empty> : pis.slice(0, 8).map(({ top: r, older, note }) => (
          <Line key={r.id} title={`${noPrefix(r.pi_no ?? "(no number)")}${(r.rev ?? 0) > 0 ? ` · Revision ${r.rev}` : ""}${r.sent_on ? " · Sent" : ""}`} doc={`/api/doc/pi/${r.id}`}
            facts={<>{`${sd(r.d)}${r.amount ? ` · ${inr(r.amount)}` : ""}${[r, ...older].some((x) => (x.adv ?? 0) > 0) ? " · advance received" : ""}${older.length ? ` · ${older.length} earlier version${older.length > 1 ? "s" : ""}` : ""}`}{note ? <div>What changed: {note}</div> : null}</>}>
            {older.length ? <Act href={`/pi/${r.id}/changes`}>What changed</Act> : null}
            <Act href={`/pi/${r.id}`}>Edit</Act>
            <Act href={`/pi/new?enquiry=${r.enquiry_id}&revise=${r.id}`}>Revise</Act>
            <Act href={`/desk/pi/new?mode=upload&enquiry=${r.enquiry_id}`}>Upload</Act>
          </Line>
        ))}
      </FolderCard>
      <FolderCard title="Payments" count={pays.total}>
        {pays.rows.length === 0 ? <Empty>No payments recorded yet.</Empty> : pays.rows.map((r) => (
          <Line key={r.id} title={`${inr(r.amount)} · ${sd(r.paid_on)}`} href={`/enquiries/${r.enquiry_id}#pay-form`} facts={[r.mode, r.reference].filter(Boolean).join(" · ") || undefined} tone="text-emerald-800" />
        ))}
      </FolderCard>
      <FolderCard title="Tax invoices" count={counts.nti} seeAll={`/desk/invoices${q}`}>
        {invs.length === 0 ? <Empty>No tax invoices yet.</Empty> : invs.slice(0, 8).map((r) => (
          <Line key={r.id} title={`${r.invoice_no ?? "(no number)"}${r.settled ? " · Paid" : " · Payment due"}`} href={`/invoices/${r.id}`} doc={undefined}
            facts={`${sd(r.d)}${r.amount ? ` · ${inr(r.amount)}` : ""}`} tone={r.settled ? "text-emerald-800" : "text-red-700"}>
            <Act href={`/invoices/${r.id}`}>Edit</Act>
          </Line>
        ))}
      </FolderCard>
    </>
  );
}
