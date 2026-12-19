import Link from "@/components/NoPrefetchLink";
import { shownNo, shortQuoteNo } from "@/lib/enqno";
import { query } from "@/lib/db";
import { PageHead, fmtDate, money, btnGhost } from "@/components/ui";
import { Mail, OPEN_BTN } from "@/components/TrackerBits";
import { parseQuoteHead } from "@/lib/quoteFromText";
import Grouped, { BY } from "./Grouped";

type Q = {
  id: number; enquiry_id: number; quote_no: string; revision: number; quote_date: string; status: string; subtotal: number; sent: boolean;
  handed: string | null; md: string | null; approved: string | null; sent_at: string | null; via: string | null; mail: string | null;
};
type E = {
  enquiry_id: number; enquiry_no: string; client_id: number; client: string; in_tally: boolean; manager: string | null; typ: string | null; roll: string | null;
  d: string | null; source: string | null; noenq: boolean; mail_in: string | null; in_mail: string | null; in_cls: string | null; in_at: string | null;
};

const TONE: Record<string, string> = { sent: "text-emerald-700", superseded: "text-stone-500", draft: "text-amber-800", with_manager: "text-sky-700", approved: "text-emerald-700", rejected: "text-red-700" };
const WHAT: Record<string, string> = { po: "PO", pi: "Proforma", invoice: "Invoice", payment: "Payment", revision_request: "Asked for revision", regret: "Regret", enquiry: "Enquiry", followup: "Reply" };
const short = (d: string | null) => (d ? fmtDate(d).replace(/ 20(\d\d)$/, " '$1") : "");
const bd = "border-t border-stone-200 align-top";

/** Every enquiry once, laid out like the dashboard tracker: when it came in, then the original quotation and each revision, with what happened to each and what the client wrote back. */
export default async function Quotes({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const spq = await searchParams;
  const view = BY.some((b) => b.k === spq.by) ? spq.by! : "enquiry";
  const tabs = (
    <div className="mb-3 flex flex-wrap items-center gap-2">
      <span className="text-[11px] font-semibold uppercase tracking-wide text-stone-600">View by</span>
      {BY.map((b) => <Link key={b.k} href={`/quotes?by=${b.k}`} className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${view === b.k ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white text-stone-800 hover:border-stone-500"}`}>{b.l}</Link>)}
    </div>
  );
  if (view !== "enquiry") return (<><PageHead title="Quotations" sub="" />{tabs}<Grouped by={view} sp={spq} /></>);
  const days = parseInt(spq.days ?? "", 10) || null;
  const status = /^[a-z_]+$/.test(spq.status ?? "") ? spq.status! : null;
  const conds = ["NOT q.is_test", days ? `q.quote_date >= current_date - ${days}` : "", status ? `q.status = '${status}'` : ""].filter(Boolean).join(" AND ");
  const enqs = await query<E>(
    `SELECT e.id AS enquiry_id, COALESCE(NULLIF(e.client_ref,''), left(regexp_replace(COALESCE(e.subject,''), '[ ]*[|].*$', ''), 50), 'Enquiry') AS enquiry_no,
            c.id AS client_id, c.name AS client, c.in_tally, u.name AS manager, e.enquiry_type AS typ, e.enquiry_date::text AS d, e.source, COALESCE(e.no_enquiry_on_file, false) AS noenq,
            (SELECT r.roll_type FROM enquiry_rolls r WHERE r.enquiry_id=e.id AND r.roll_type IS NOT NULL ORDER BY r.line_no, r.id LIMIT 1) AS roll,
            (SELECT m.gmail_msg_id FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' AND m.classification='enquiry' ORDER BY m.sent_at LIMIT 1) AS mail_in,
            inb.gmail_msg_id AS in_mail, inb.classification AS in_cls, inb.sent_at::text AS in_at
     FROM enquiries e JOIN clients c ON c.id=e.client_id LEFT JOIN app_users u ON u.id=e.sales_manager_id
     LEFT JOIN LATERAL (SELECT m.gmail_msg_id, m.classification, m.sent_at FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in'
                        AND m.classification IN ('po','pi','revision_request','regret','payment','invoice') ORDER BY m.sent_at DESC LIMIT 1) inb ON true
     WHERE e.id IN (SELECT q.enquiry_id FROM quotes q WHERE ${conds} GROUP BY q.enquiry_id ORDER BY max(q.quote_date) DESC, max(q.id) DESC LIMIT 120)`);
  const ids = enqs.map((e) => e.enquiry_id);
  const quotes = ids.length ? await query<Q>(
    `SELECT q.id, q.enquiry_id, q.quote_no, q.revision, q.quote_date::text AS quote_date, q.status, q.subtotal::float8 AS subtotal, (q.sent_at IS NOT NULL OR q.status='sent') AS sent,
            q.handed_at::date::text AS handed, q.md_shared_at::date::text AS md, q.approved_at::date::text AS approved, q.sent_at::date::text AS sent_at, q.sent_via AS via,
            COALESCE((SELECT m.gmail_msg_id FROM emails m WHERE m.enquiry_id=q.enquiry_id AND m.direction='out' AND m.classification IN ('quotation','revised_quotation') AND q.sent_at IS NOT NULL
                      AND abs(extract(epoch FROM (m.sent_at - q.sent_at))) < 259200 ORDER BY abs(extract(epoch FROM (m.sent_at - q.sent_at))) LIMIT 1),
                     (SELECT a.email_key FROM email_attachments a WHERE a.saved_path = q.pdf_url AND q.pdf_url IS NOT NULL LIMIT 1)) AS mail
     FROM quotes q WHERE q.enquiry_id = ANY($1::int[]) AND NOT q.is_test ORDER BY q.revision, q.id`, [ids]) : [];
  // the name each enquiry's latest quotation was addressed to (saved on it, or read from the printed PDF)
  const heads = ids.length ? await query<{ enquiry_id: number; bill: string | null; place: string | null; t: string | null }>(
    `SELECT DISTINCT ON (q.enquiry_id) q.enquiry_id, q.bill_to_name AS bill, q.bill_to_place AS place, left(a.text_content, 1500) AS t
     FROM quotes q LEFT JOIN email_attachments a ON a.saved_path = q.pdf_url AND q.pdf_url IS NOT NULL
     WHERE q.enquiry_id = ANY($1::int[]) AND NOT q.is_test ORDER BY q.enquiry_id, q.revision DESC, q.id DESC`, [ids]) : [];
  const quotedAs = new Map<number, { name: string; place: string | null }>();
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  for (const h of heads) {
    const p = h.t ? parseQuoteHead(h.t) : null;
    const name = (h.bill || p?.name || "").trim();
    if (name) quotedAs.set(h.enquiry_id, { name, place: (h.place || p?.place || "").trim() || null });
  }
  const by = new Map<number, Q[]>();
  for (const q of quotes) (by.get(q.enquiry_id) ?? by.set(q.enquiry_id, []).get(q.enquiry_id)!).push(q);
  const newest = (id: number) => Math.max(0, ...(by.get(id) ?? []).map((q) => Date.parse(q.quote_date) || 0));
  const order = [...enqs].sort((a, b) => newest(b.enquiry_id) - newest(a.enquiry_id));

  const Th = ({ children }: { children?: React.ReactNode }) => <th className="whitespace-nowrap px-1.5 pb-1.5 pt-1 text-left text-[9.5px] font-semibold uppercase leading-tight tracking-wide text-stone-600">{children}</th>;

  // one quotation: date on top, then what it is worth and where it stands, then the document and the mail
  const cell = (q: Q | undefined, earlier = 0) => !q ? <span className="text-stone-400">—</span> : (
    <div className="leading-tight">
      <div>{q.sent_at ? short(q.sent_at) : short(q.quote_date)}{q.via ? <span className="ml-1 text-stone-500">{q.via.replace(/_/g, " ")}</span> : null}{earlier ? <span className="ml-1 text-[9.5px] text-stone-500">+{earlier} earlier</span> : null}</div>
      <div className="text-[9.5px] text-stone-600"><span className="tabular-nums">{money(q.subtotal)}</span> · <span className={`font-semibold capitalize ${TONE[q.status] ?? ""}`}>{q.status.replace(/_/g, " ")}</span></div>
      {(q.handed || q.md || q.approved) && (
        <div className="text-[9.5px] text-stone-500">{[q.handed ? `manager ${short(q.handed)}` : "", q.md ? `MD ${short(q.md)}` : "", q.approved ? `approved ${short(q.approved)}` : ""].filter(Boolean).join(" · ")}</div>
      )}
      <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[9.5px]">
        <Link href={`/quotes/${q.id}`} title={q.quote_no} className={OPEN_BTN}>Open quotation</Link>
        {q.sent ? <Mail mid={q.mail} label="Mail sent" /> : null}
      </div>
    </div>
  );

  return (
    <>
      <PageHead title="Quotations" sub={`${order.length} enquiries with quotations${days ? ` - last ${days} days` : ""}${status ? ` - ${status.replace(/_/g, " ")}` : ""} · the original and every revision, with its documents and mails`} right={<a href="/api/export?what=quotes" className={btnGhost}>Download Excel</a>} />
      {tabs}
      <div className="overflow-x-auto rounded-xl border border-stone-300 bg-white px-1 pb-1 shadow-[0_1px_2px_rgba(28,25,23,0.06)]">
        <table className="w-full min-w-[1100px] border-collapse text-[10.5px]">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 min-w-[14rem] bg-white px-2 pb-1.5 pt-1 text-left text-[9.5px] font-semibold uppercase tracking-wide text-stone-600">Company · work</th>
              <Th>Quotation no.</Th><Th>Enquiry received</Th><Th>Sales manager</Th><Th>Original quotation</Th><Th>Revision 1</Th><Th>Revision 2 +</Th><Th>Client wrote back</Th><Th></Th>
            </tr>
          </thead>
          <tbody>
            {order.map((e) => {
              const qs = by.get(e.enquiry_id) ?? [];
              const orig = qs[0], r1 = qs[1], rest = qs.slice(2), last = qs[qs.length - 1];
              return (
                <tr key={e.enquiry_id} className="group hover:bg-stone-50">
                  <td className={`sticky left-0 z-10 ${bd} bg-white px-2 py-1.5 group-hover:bg-stone-50`}>
                    <div className="flex items-center gap-1.5">
                      <Link className="block max-w-[12rem] truncate text-[12px] font-semibold text-stone-950 hover:text-red-700" title="Open this enquiry and its mails" href={`/enquiries/${e.enquiry_id}`}>{e.client}</Link>
                      <span className={`rounded px-1 text-[9px] font-bold ${e.in_tally ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}>{e.in_tally ? "CLIENT" : "LEAD"}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-1.5 text-[10.5px] text-stone-600">
                      <span>{e.typ === "jobwork" ? "Jobwork" : "New roll"}</span>
                      {e.roll && <span>{e.roll}</span>}
                    </div>
                    {quotedAs.get(e.enquiry_id) && norm(quotedAs.get(e.enquiry_id)!.name) !== norm(e.client) && (
                      <div className="text-[10.5px] text-stone-700" title="The name printed on the quotation (M/s.)">Quoted as: <b>{quotedAs.get(e.enquiry_id)!.name}</b>{quotedAs.get(e.enquiry_id)!.place ? ` · ${quotedAs.get(e.enquiry_id)!.place}` : ""}</div>
                    )}
                    {shownNo(e.enquiry_no) ? <div className="text-[10.5px] text-stone-500">{shownNo(e.enquiry_no)}</div> : null}
                    {e.noenq && <span title="We sent a quotation, but no enquiry was received (phone, WhatsApp, visit, or before the mailbox)" className="mt-0.5 inline-block rounded bg-stone-200 px-1 text-[9px] font-semibold text-stone-700">NO ENQUIRY RECEIVED · QUOTE SENT</span>}
                    <Link href={`/clients/${e.client_id}`} title="Company page: all its enquiries and health" className="ml-0.5 rounded px-1 text-[9.5px] text-stone-400 hover:bg-stone-100 hover:text-red-700">company ↗</Link>
                  </td>
                  <td className={`${bd} whitespace-nowrap px-1.5 py-1.5 align-top`}>
                    {[...new Set(qs.map((x) => x.quote_no))].map((n) => (
                      <div key={n} className="text-[12px] font-bold text-stone-950" title={n}>{shortQuoteNo(n)}<span className="ml-1 text-[9.5px] font-normal text-stone-500">{n.split("/").slice(1, 2)[0]}</span></div>
                    ))}
                    {qs.length > 1 ? <div className="text-[9.5px] text-stone-500">{qs.length - 1} revision{qs.length - 1 === 1 ? "" : "s"}</div> : null}
                  </td>
                  <td className={`${bd} px-1.5 py-1`}>
                    <div className="leading-tight">
                      <div>{short(e.d) || "—"}</div>
                      {e.source && !e.noenq && <div className="text-[9.5px] text-stone-500">{e.source}</div>}
                      <div className="mt-0.5 text-[9.5px]"><Mail mid={e.mail_in} label="Mail received" /></div>
                    </div>
                  </td>
                  <td className={`${bd} whitespace-nowrap px-1.5 py-1`}>{e.manager ?? "—"}</td>
                  <td className={`${bd} px-1.5 py-1`}>{cell(orig)}</td>
                  <td className={`${bd} px-1.5 py-1`}>{cell(r1)}</td>
                  <td className={`${bd} px-1.5 py-1`}>{cell(rest[rest.length - 1], Math.max(0, rest.length - 1))}</td>
                  <td className={`${bd} px-1.5 py-1`}>
                    {e.in_cls ? <div className="leading-tight"><div>{short(e.in_at)}</div><div className="text-[9.5px] font-semibold text-stone-700">{WHAT[e.in_cls] ?? e.in_cls}</div><div className="mt-0.5 text-[9.5px]"><Mail mid={e.in_mail} label="Mail received" /></div></div> : <span className="text-stone-400">—</span>}
                  </td>
                  <td className={`${bd} whitespace-nowrap px-1.5 py-1 text-right`}>
                    {last && last.sent && <Link href={`/enquiries/${e.enquiry_id}/quote?revise=${last.id}`} title="Make a corrected version of the latest sent quotation" className="rounded border border-red-300 bg-red-50 px-1.5 py-0.5 text-[10px] font-semibold text-red-700 hover:border-red-600">+ Make revision</Link>}
                    {last && !last.sent && <Link href={`/enquiries/${e.enquiry_id}/quote?edit=${last.id}`} title="Open this draft in the editor" className="rounded border border-stone-300 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-stone-800 hover:border-stone-600">Edit draft</Link>}
                  </td>
                </tr>
              );
            })}
            {order.length === 0 && <tr><td colSpan={9} className="p-8 text-center text-stone-400">No quotations yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
