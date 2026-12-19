import Link from "@/components/NoPrefetchLink";
import { madeFromText } from "@/lib/madeFrom";
import type { ReactNode } from "react";
import type { JourneyRow } from "@/lib/deskJourney";
import { fmtDate } from "@/components/ui";
import { docHref } from "@/lib/files";
import { ReviewedBox } from "@/components/ReviewControls";

const noPrefix = (n: string) => n.replace(/^ARLLP\/[^/]+\/\d{4}-\d{2}\//, "").replace(/^ARLLP\/PI\//, "");
const inr = (v: number | null | undefined) => (v == null ? "" : "₹ " + Math.round(v).toLocaleString("en-IN"));
const sd = (d: string | null | undefined) => (d ? fmtDate(d.slice(0, 10)).replace(/ 20(\d\d)$/, " '$1") : "");

type Tone = "green" | "amber" | "grey" | "red";
const TONE: Record<Tone, string> = { green: "text-emerald-800", amber: "text-amber-800", grey: "text-stone-800", red: "text-red-700" };

/** One action word, plain text. Always in this order: Make, Edit, Revise, Upload. */
const A = ({ href, children }: { href: string; children: ReactNode }) => (
  <Link href={href} className="whitespace-nowrap text-[13px] font-semibold text-red-700 underline-offset-2 hover:underline">{children}</Link>
);

/**
 * One field of the row. Every cell is three lines, and the three lines of every cell in a row share the same three tracks,
 * so across the whole row the names sit on one line, the dates on the next, and the action words on the last:
 *   1. the name (it opens the document or page itself)   2. its date (a dash when there is none)   3. the actions, side by side
 */
function Cell({ label, tone = "grey", doc, page, date, sub, children, first }: { label?: ReactNode; tone?: Tone; doc?: string | null; page?: string; date?: string | null; sub?: ReactNode; children?: ReactNode; first?: boolean }) {
  const cls = `block min-w-0 text-[13px] font-semibold leading-5 ${label ? TONE[tone] : "text-stone-400"}`;
  const link = "underline decoration-stone-300 underline-offset-2 hover:decoration-current";
  const wrap = first ? "" : "truncate";
  const tip = typeof label === "string" ? label : undefined;
  return (
    <div className={`row-span-3 grid min-w-0 [grid-template-rows:subgrid] px-3 py-2.5 ${first ? "sticky left-0 z-10 bg-white" : "border-l border-stone-200"}`}>
      <div className="min-w-0">
        {!label ? <div className={`${cls} truncate`}>—</div>
          : doc ? <a href={doc} target="_blank" rel="noreferrer" className={`${cls} ${wrap} ${link}`} title={tip}>{label}</a>
          : page ? <Link href={page} className={`${cls} ${wrap} ${link}`} title={tip}>{label}</Link>
          : <div className={`${cls} ${wrap}`} title={tip}>{label}</div>}
        {sub ? <div className="text-[12.5px] leading-5 text-stone-600">{sub}</div> : null}
      </div>
      <div className="min-w-0 truncate text-[12.5px] leading-5">
        <span className="text-stone-400">Date </span><span className={label && date ? "text-stone-800" : "text-stone-400"}>{label && date ? date : "—"}</span>
      </div>
      <div className="flex items-end gap-x-3 whitespace-nowrap">{children}</div>
    </div>
  );
}

const COLS = ["Enquiry", "Costing sheet", "Quotation", "Revision", "PI", "PO / Challan", "Advance", "Tax invoice", "Balance", "Reminder"];
const WIDTHS = "grid-cols-[19rem_11rem_14rem_12rem_14rem_15rem_9rem_11rem_10rem_9rem]";

/** Many rollers: the first three names and how many more, so the cell stays one short line (the full list is on the enquiry). */
function shortRollers(s: string | null): string {
  if (!s) return "Roller not read yet";
  if (s.split(", ").length <= 3) return s;
  const names = [...new Set(s.split(", ").map((x) => x.replace(/ \d+x\d+$/, "")))];
  return names.slice(0, 3).join(", ") + (names.length > 3 ? ` +${names.length - 3} more` : "");
}

/** Where a quotation or PI stands, in words: sent to the client (and how), with the manager, or made but not sent yet. */
function standing(sent: boolean, via: string | null, mailed: boolean, handed: string | null, madeText: string): { text: string; tone: Tone } {
  if (sent) return { text: `Sent to client${mailed || /mail/i.test(via ?? "") ? " by mail" : /whats/i.test(via ?? "") ? " on WhatsApp" : ""}`, tone: "green" };
  if (handed) return { text: "With manager", tone: "amber" };
  return { text: madeText, tone: "grey" };
}

export default function Journey({ rows, back }: { rows: JourneyRow[]; back?: string }) {
  if (rows.length === 0) return <div className="rounded-xl border border-dashed border-stone-300 bg-white px-4 py-6 text-center text-[14px] text-stone-600">No enquiries for this company yet.</div>;
  return (
    <div className="overflow-x-auto rounded-xl border border-stone-300 bg-white shadow-[0_1px_2px_rgba(28,25,23,0.06)]">
      <div className="min-w-max">
        <div className={`grid ${WIDTHS} border-b border-red-200 bg-red-50 text-[10.5px] font-extrabold uppercase leading-tight tracking-wide text-stone-950`}>
          {COLS.map((c, k) => <div key={c} className={`px-3 py-2.5 ${k === 0 ? "sticky left-0 z-10 bg-red-50" : "border-l border-red-200"}`}>{c}</div>)}
        </div>
        {rows.map((r) => {
          const e = r.id;
          const sentQ = r.q_status === "sent";
          const adv = r.paid_adv;
          const piDoc = docHref(r.pi_pdf) ?? (r.pi_id ? `/api/doc/pi/${r.pi_id}` : null);
          const poDoc = docHref(r.po_pdf);
          const tiDoc = docHref(r.ti_pdf) ?? docHref(r.ti_copy);
          const hasRev = !!r.q_id && (r.q_rev ?? 0) > 0;
          const qs = standing(sentQ || !!r.q_sent, r.q_via, r.q_mailed, r.q_handed, r.q_status === "approved" ? "Approved, not sent yet" : "Draft, not sent yet");
          const ps = standing(!!r.pi_sent || r.pi_mailed || !!r.pi_via, r.pi_via, r.pi_mailed, r.pi_handed, "Raised, not sent yet");
          const stat = (s: { text: string; tone: Tone }) => <span className={`font-semibold ${TONE[s.tone]}`}>{s.text}</span>;
          const costHref = `/enquiries/${e}/costing${r.cost_roll ? `?roll=${r.cost_roll}` : ""}`;
          return (
            <div key={e} className={`grid ${WIDTHS} grid-rows-[auto_auto_auto] gap-y-0.5 border-b border-stone-200 bg-white last:border-b-0`}>
              {/* Enquiry: the roller (opens the enquiry), the work and the date */}
              <Cell first label={shortRollers(r.rollers)} page={`/enquiries/${e}`} sub={<>{r.work}<div><ReviewedBox id={e} reviewed={r.reviewed} /></div></>} date={sd(r.d)}>
                <A href={`/enquiries/${e}#edit`}>Edit</A>
              </Cell>
              {/* Costing sheet */}
              <Cell label={r.ncost ? `${r.ncost} sheet${r.ncost > 1 ? "s" : ""}${r.ncost_ok ? ` · ${r.ncost_ok} approved` : ""}` : undefined} tone={r.ncost_ok ? "green" : "amber"} page={costHref} date={sd(r.cost_date)}>
                {r.ncost ? <A href={costHref}>Edit</A> : <A href={`/enquiries/${e}/costing`}>Make</A>}
              </Cell>
              {/* Quotation */}
              <Cell label={r.q_id ? noPrefix(r.quote_no ?? "") : r.npi ? "None (PI first)" : undefined} sub={r.q_id ? <>{stat(qs)}{madeFromText(r.q_made) ? <div className="text-stone-800">{madeFromText(r.q_made)}</div> : null}</> : undefined} tone={qs.tone} doc={r.q_id ? `/quotes/${r.q_id}/pdf` : null} date={sd(r.q_date)}>
                {!r.q_id ? <A href={`/enquiries/${e}/quote`}>Make</A> : !sentQ ? <A href={`/enquiries/${e}/quote?edit=${r.q_id}`}>Edit</A> : null}
                <A href={`/quotes/upload?enquiry=${e}`}>Upload</A>
              </Cell>
              {/* Revision: make a revision, or upload a revised one made outside */}
              <Cell label={hasRev ? `Revision ${r.q_rev}` : undefined} tone="green" doc={hasRev ? `/quotes/${r.q_id}/pdf` : null} date={hasRev ? sd(r.q_date) : null}>
                <A href={`/enquiries/${e}/revise`}>Make</A>
                <A href={`/quotes/upload?enquiry=${e}${r.q_id ? "&revised=1" : ""}`}>Upload</A>
              </Cell>
              {/* PI */}
              <Cell label={r.pi_id ? `${noPrefix(r.pi_no ?? "PI")}${(r.pi_rev ?? 0) > 0 ? ` · Rev ${r.pi_rev}` : ""}` : undefined} sub={r.pi_id ? stat(ps) : undefined} tone={ps.tone} doc={piDoc} date={sd(r.pi_date)}>
                {r.pi_id ? <><A href={`/pi/new?enquiry=${e}&edit=${r.pi_id}`}>Edit</A><A href={`/pi/new?enquiry=${e}&revise=${r.pi_id}`}>Revise</A><A href={`/pi/${r.pi_id}?draft=1#mail`}>Mail</A></> : <A href={`/pi/new?enquiry=${e}`}>Make</A>}
                <A href={`/desk/pi/new?mode=upload&enquiry=${e}`}>Upload</A>
              </Cell>
              {/* PO, or the challan the rollers came on (a job work order often has no PO) */}
              <Cell label={r.npo ? (r.po_no ?? "PO") : r.ch_no ? `Challan ${r.ch_no}` : undefined} tone="green" doc={r.npo ? poDoc : docHref(r.ch_file)} page={r.npo ? (poDoc ? undefined : `/po/new?enquiry=${e}&edit=last${back ? `&back=${back}` : ""}`) : `/desk/challan?q=${encodeURIComponent(r.ch_no ?? "")}`} sub={r.npo ? (
                <>
                  {r.pos.map((p) => (
                    <div key={p.id} className="truncate">
                      <Link href={`/po/${p.id}`} className="font-semibold underline underline-offset-2 hover:text-red-700">
                        <span className={p.status === "active" ? "text-amber-800" : p.status === "dispatched" ? "text-emerald-800" : "text-stone-700"}>{p.status === "active" ? "Active order" : p.status === "dispatched" ? "Dispatched" : "See PO"}</span>
                        {r.pos.length > 1 ? ` · ${p.no ?? "PO"}` : " · open"}
                      </Link>
                    </div>
                  ))}
                  {r.ch_no ? <div>Challan {r.ch_no}</div> : null}
                </>
              ) : undefined} date={sd(r.npo ? r.po_date : r.ch_date)}>
                {r.npo ? <A href={`/po/new?enquiry=${e}&edit=last${back ? `&back=${back}` : ""}`}>Edit</A> : null}
                <A href={`/po/new?enquiry=${e}${back ? `&back=${back}` : ""}`}>Upload PO</A>
                <A href={`/desk/challan/new?enquiry=${e}`}>+ Challan</A>
              </Cell>
              {/* Advance */}
              <Cell label={adv > 0 ? inr(adv) : undefined} tone="green" page={`/enquiries/${e}?open=order#pay-form`} date={sd(r.adv_date)}>
                <A href={`/enquiries/${e}?open=order#pay-form`}>{adv > 0 ? "Edit" : "Record"}</A>
              </Cell>
              {/* Tax invoice */}
              <Cell label={r.ti_id ? `${r.ti_no ?? "TI"}${r.nti > 1 ? ` (+${r.nti - 1})` : ""}` : undefined} tone="green" doc={tiDoc} page={tiDoc ? undefined : r.ti_id ? `/invoices/${r.ti_id}` : undefined} date={sd(r.ti_date)}>
                {r.ti_id ? <A href={`/invoices/${r.ti_id}`}>Edit</A> : null}
                <A href={`/invoices/new?enquiry=${e}`}>Make</A>
              </Cell>
              {/* Balance */}
              <Cell label={r.nti ? (r.due > 0 ? `${inr(r.due)} due` : "Paid") : undefined} tone={r.due > 0 ? "red" : "green"} date={r.last_paid ? `Last paid ${sd(r.last_paid)}` : null}>
                {r.nti && r.due > 0 ? <A href={`/enquiries/${e}?open=order#pay-form`}>Record</A> : null}
              </Cell>
              {/* Reminder */}
              <Cell label={r.last_reminder ? "Reminder sent" : r.due > 0 ? "None yet" : undefined} tone={r.last_reminder ? "grey" : "amber"} page={r.due > 0 || r.last_reminder ? `/enquiries/${e}` : undefined} date={r.last_reminder ? sd(r.last_reminder) : null} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
