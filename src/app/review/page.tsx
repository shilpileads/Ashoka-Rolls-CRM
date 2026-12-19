import Link from "@/components/NoPrefetchLink";
import { query } from "@/lib/db";
import { PageHead, fmtDate } from "@/components/ui";
import { inrShort } from "@/lib/estimate";
import { makeClients, markQuoteOnly, mergeEnquiries } from "@/lib/reviewActions";
import { dismissMail, dismissMany } from "@/lib/mailActions";
import BulkBar from "@/components/BulkBar";

export const dynamic = "force-dynamic";
const LIVE = "e.duplicate_of IS NULL AND NOT c.hidden AND NOT c.not_a_company";
const short = (d: string | null) => (d ? fmtDate(d).replace(/ 20(\d\d)$/, " ’$1") : "—");
const btn = "rounded-md border border-stone-300 bg-white px-2.5 py-1 text-[12px] font-semibold text-stone-900 hover:bg-stone-50";
const th = "px-2 py-1.5 text-left";

export default async function Review() {
  const quoteOnly = await query<{ id: number; client_id: number; company: string; typ: string; roll: string | null; q_nos: string | null; first_q: string | null; value: number | null; in_tally: boolean; stage: string }>(
    `SELECT e.id, e.client_id, c.name AS company, e.enquiry_type AS typ, c.in_tally, e.stage,
            (SELECT r.roll_type FROM enquiry_rolls r WHERE r.enquiry_id=e.id ORDER BY r.line_no, r.id LIMIT 1) AS roll,
            (SELECT string_agg(DISTINCT q.quote_no, ', ') FROM quotes q WHERE q.enquiry_id=e.id) AS q_nos,
            (SELECT min(q.quote_date)::text FROM quotes q WHERE q.enquiry_id=e.id) AS first_q,
            (SELECT sum(l.qty*l.unit_price)::float8 FROM quote_lines l JOIN quotes q ON q.id=l.quote_id
               WHERE q.enquiry_id=e.id AND q.revision=(SELECT max(revision) FROM quotes WHERE enquiry_id=e.id)) AS value
     FROM enquiries e JOIN clients c ON c.id=e.client_id
     WHERE ${LIVE} AND NOT e.no_enquiry_on_file
       AND EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id)
       AND NOT EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' AND m.classification IN ('enquiry','followup'))
     ORDER BY first_q DESC NULLS LAST`);
  const markedCount = (await query<{ n: number }>(`SELECT count(*)::int AS n FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE ${LIVE} AND e.no_enquiry_on_file`))[0]?.n ?? 0;

  const ordered = await query<{ id: number; name: string; enq: number; pos: number; pis: number; invoices: number; payments: number; last_doc: string | null }>(
    `SELECT c.id, c.name, count(DISTINCT e.id)::int AS enq, count(DISTINCT po.id)::int AS pos, count(DISTINCT pi.id)::int AS pis,
            count(DISTINCT i.id)::int AS invoices, count(DISTINCT y.id)::int AS payments,
            greatest(max(i.invoice_date), max(po.po_date))::text AS last_doc
     FROM clients c JOIN enquiries e ON e.client_id=c.id AND e.duplicate_of IS NULL
     LEFT JOIN purchase_orders po ON po.enquiry_id=e.id LEFT JOIN proforma_invoices pi ON pi.enquiry_id=e.id
     LEFT JOIN invoices i ON i.enquiry_id=e.id LEFT JOIN payments y ON y.enquiry_id=e.id
     WHERE NOT c.in_tally AND NOT c.hidden AND NOT c.not_a_company
     GROUP BY c.id, c.name HAVING count(po.id)+count(pi.id)+count(i.id)+count(y.id) > 0
     ORDER BY (count(i.id)+count(y.id) > 0) DESC, last_doc DESC NULLS LAST`);

  const pairs = await query<{ co: string; a: number; b: number; ad: string; bd: string; roll: string | null; dia: number | null; fl: number | null; aq: number; bq: number; qa: number | null; qb: number | null; as_: string; bs: string }>(
    `SELECT DISTINCT c.name AS co, a.id AS a, b.id AS b, a.enquiry_date::text AS ad, b.enquiry_date::text AS bd, ra.roll_type AS roll, ra.dia::float8 AS dia, ra.fl::float8 AS fl,
            (SELECT count(*)::int FROM quotes q WHERE q.enquiry_id=a.id) AS aq, (SELECT count(*)::int FROM quotes q WHERE q.enquiry_id=b.id) AS bq,
            ra.qty AS qa, rb.qty AS qb, a.stage AS as_, b.stage AS bs
     FROM enquiries a JOIN enquiries b ON b.client_id=a.client_id AND b.id>a.id AND b.enquiry_type=a.enquiry_type AND abs(b.enquiry_date-a.enquiry_date)<=60
     JOIN clients c ON c.id=a.client_id
     JOIN enquiry_rolls ra ON ra.enquiry_id=a.id
     JOIN enquiry_rolls rb ON rb.enquiry_id=b.id AND lower(COALESCE(rb.roll_type,''))=lower(COALESCE(ra.roll_type,'')) AND rb.dia IS NOT DISTINCT FROM ra.dia AND rb.fl IS NOT DISTINCT FROM ra.fl
     WHERE a.duplicate_of IS NULL AND b.duplicate_of IS NULL AND NOT c.hidden AND (ra.dia IS NOT NULL OR ra.roll_type IS NOT NULL) AND a.enquiry_date >= '2025-04-01'
     ORDER BY ad DESC LIMIT 30`);

  const history = await query<{ gmail_msg_id: string; sent_at: string; from_addr: string | null; from_name: string | null; subject: string | null; classification: string | null; client: string | null; atts: number }>(
    `SELECT m.gmail_msg_id, m.sent_at::text AS sent_at, m.from_addr, m.from_name, m.subject, m.classification, c.name AS client,
            (SELECT count(*)::int FROM email_attachments a WHERE a.email_key=m.gmail_msg_id) AS atts
     FROM emails m LEFT JOIN clients c ON c.id=m.client_id WHERE m.inbox_status='history' ORDER BY m.sent_at DESC LIMIT 300`);
  const KIND: Record<string, string> = { enquiry: "Enquiry", quotation: "Quotation sent", revised_quotation: "Revised quotation", po: "PO received", pi: "Proforma" };

  return (
    <>
      <PageHead title="To review" sub="Three small decisions that clean the numbers. Nothing changes until you click." />

      <section className="mb-6">
        <h2 className="mb-1 text-[13px] font-bold text-stone-900">1 · Quotation sent, but no enquiry on file · {quoteOnly.length}{markedCount ? ` (${markedCount} already marked)` : ""}</h2>
        <p className="mb-2 text-[12px] text-stone-700">We have the quotation but never saw the request itself (phone, WhatsApp, visit, or before the mailbox). Marking keeps the record, tags it &ldquo;No enquiry on file&rdquo; and dates it from its first quotation.</p>
        <form action={markQuoteOnly}>
          {quoteOnly.map((r) => <input key={r.id} type="hidden" name="shown" value={r.id} />)}
          <div className="mb-1.5 flex gap-2"><button className={btn}>Mark ticked</button><button name="all" value="1" className={btn}>Mark all {quoteOnly.length} shown</button></div>
          <div className="max-h-[28rem] overflow-auto rounded-xl border border-stone-300 bg-white">
            <table className="w-full text-[12.5px]">
              <thead className="sticky top-0 bg-stone-50 text-[10px] uppercase tracking-wider text-stone-600">
                <tr><th className="w-8 px-2 py-1.5" /><th className={th}>Company</th><th className={th}>Work</th><th className={th}>Roll</th>
                  <th className={th}>Quotation</th><th className={th}>First quoted</th><th className="px-2 py-1.5 text-right">Value</th><th className={th}>Stage</th></tr>
              </thead>
              <tbody>
                {quoteOnly.map((r) => (
                  <tr key={r.id} className="border-t border-stone-100">
                    <td className="px-2 py-1"><input type="checkbox" name="pick" value={r.id} className="accent-red-600" /></td>
                    <td className="px-2 py-1 font-medium"><Link href={`/enquiries/${r.id}`} className="hover:text-red-700">{r.company}</Link> <span className={`ml-1 rounded px-1 text-[9px] font-bold ${r.in_tally ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}>{r.in_tally ? "CLIENT" : "LEAD"}</span></td>
                    <td className="px-2 py-1">{r.typ === "new_roll" ? "New roll" : "Jobwork"}</td>
                    <td className="px-2 py-1">{r.roll ?? "—"}</td>
                    <td className="px-2 py-1 text-stone-700">{r.q_nos ?? "—"}</td>
                    <td className="px-2 py-1">{short(r.first_q)}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{r.value ? inrShort(r.value) : "—"}</td>
                    <td className="px-2 py-1 capitalize">{r.stage}</td>
                  </tr>
                ))}
                {quoteOnly.length === 0 && <tr><td colSpan={8} className="py-6 text-center text-stone-600">Nothing left to mark.</td></tr>}
              </tbody>
            </table>
          </div>
        </form>
      </section>

      <section className="mb-6">
        <h2 className="mb-1 text-[13px] font-bold text-stone-900">2 · Ordered or billed, but still shown as leads · {ordered.length}</h2>
        <p className="mb-2 text-[12px] text-stone-700">
          These companies have a PO, invoice or payment on record, so they are not leads. They were not matched to your accounts list, most likely because the name is written differently there.
          <b> Billed</b> ones are certain (ticked for you). <b>PO only</b> ones are your call: old orders, or billed under another name.
        </p>
        <form action={makeClients}>
          <div className="mb-1.5 text-[12px] text-stone-700">A company is a Tally client only when it is in a Tally import (current or old books). An order or a bill does not change that, so this list is for information.</div>
          <div className="max-h-[26rem] overflow-auto rounded-xl border border-stone-300 bg-white">
            <table className="w-full text-[12.5px]">
              <thead className="sticky top-0 bg-stone-50 text-[10px] uppercase tracking-wider text-stone-600">
                <tr><th className="w-8 px-2 py-1.5" /><th className={th}>Company</th><th className="px-2 py-1.5 text-right">Enquiries</th><th className="px-2 py-1.5 text-right">POs</th>
                  <th className="px-2 py-1.5 text-right">Proformas</th><th className="px-2 py-1.5 text-right">Invoices</th><th className="px-2 py-1.5 text-right">Payments</th><th className={th}>Last</th><th className={th}>Evidence</th></tr>
              </thead>
              <tbody>
                {ordered.map((r) => {
                  const billed = r.invoices + r.payments > 0;
                  return (
                    <tr key={r.id} className="border-t border-stone-100">
                      <td className="px-2 py-1"><input type="checkbox" name="pick" value={r.id} defaultChecked={billed} className="accent-red-600" /></td>
                      <td className="px-2 py-1 font-medium"><Link href={`/clients/${r.id}`} className="hover:text-red-700">{r.name}</Link></td>
                      <td className="px-2 py-1 text-right tabular-nums">{r.enq}</td><td className="px-2 py-1 text-right tabular-nums">{r.pos}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{r.pis}</td><td className="px-2 py-1 text-right tabular-nums">{r.invoices}</td><td className="px-2 py-1 text-right tabular-nums">{r.payments}</td>
                      <td className="px-2 py-1">{short(r.last_doc)}</td>
                      <td className="px-2 py-1"><span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${billed ? "bg-emerald-100 text-emerald-900" : "bg-amber-100 text-amber-900"}`}>{billed ? "Billed" : "PO only"}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </form>
      </section>

      <section className="mb-8">
        <h2 className="mb-1 text-[13px] font-bold text-stone-900">3 · Possible duplicates · {pairs.length}</h2>
        <p className="mb-2 text-[12px] text-stone-700">
          Same company, same work, same roll and size, within 60 days, since Apr 2025. No two enquiries share a mail thread or a quotation number, so these are the only candidates.
          Merge moves everything onto record A and hides B.
        </p>
        <div className="space-y-2">
          {pairs.map((p) => (
            <div key={`${p.a}-${p.b}`} className="flex flex-wrap items-center gap-3 rounded-xl border border-stone-300 bg-white px-3 py-2 text-[12.5px]">
              <span className="font-semibold">{p.co}</span>
              <span>{p.roll ?? "roll"}{p.dia ? ` · Ø${p.dia}` : ""}{p.fl ? ` × ${p.fl}` : ""}</span>
              <span className="text-stone-700">A <Link className="underline" href={`/enquiries/${p.a}`}>{short(p.ad)}</Link> · qty {p.qa ?? "—"} · {p.aq} quote(s) · {p.as_}</span>
              <span className="text-stone-700">B <Link className="underline" href={`/enquiries/${p.b}`}>{short(p.bd)}</Link> · qty {p.qb ?? "—"} · {p.bq} quote(s) · {p.bs}</span>
              <form action={mergeEnquiries} className="ml-auto">
                <input type="hidden" name="keep" value={p.a} /><input type="hidden" name="drop" value={p.b} />
                <button className={btn}>Merge B into A</button>
              </form>
            </div>
          ))}
          {pairs.length === 0 && <div className="rounded-xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-600">No duplicates left.</div>}
        </div>
      </section>

      <section className="mb-8">
        <h2 className="mb-1 text-[13px] font-bold text-stone-900">4 · From the info@ history: requests, quotations and POs with no enquiry · {history.length}</h2>
        <p className="mb-2 text-[12px] text-stone-700">Business mail read from the info@ mailbox that belongs to no enquiry in the app. Nothing was created automatically. Open one to read it, then press <b>Create enquiry</b>, or tick the ones that are not and press <b>Not an enquiry</b>.</p>
        {history.length === 0 ? <div className="rounded-xl border border-dashed border-stone-300 bg-white p-6 text-center text-sm text-stone-600">Nothing to review.</div> : (
          <form action={dismissMany}>
            <input type="hidden" name="back" value="/review" />
            {history.map((h) => <input key={h.gmail_msg_id} type="hidden" name="shown" value={h.gmail_msg_id} />)}
            <BulkBar total={history.length} deleteAction={dismissMany} />
            <div className="max-h-[32rem] space-y-1 overflow-auto">
              {history.map((h) => (
                <div key={h.gmail_msg_id} className="flex items-start gap-2">
                  <input type="checkbox" name="pick" value={h.gmail_msg_id} className="mt-2 accent-red-600" />
                  <div className="min-w-0 flex-1 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-[12.5px]">
                    <div className="flex flex-wrap items-center gap-x-2">
                      <span className="rounded bg-stone-100 px-1.5 text-[11px] font-semibold text-stone-800">{KIND[h.classification ?? ""] ?? h.classification}</span>
                      <span className="font-medium text-stone-900">{h.client ?? h.from_name ?? h.from_addr}</span>
                      <span className="max-w-[34rem] truncate text-stone-700">{h.subject}</span>
                      {h.atts > 0 && <span className="text-[11px] text-stone-600">📎 {h.atts}</span>}
                      <span className="ml-auto whitespace-nowrap text-[11px] text-stone-600">{short(h.sent_at)}</span>
                      <Link href={`/mail/draft?m=${encodeURIComponent(h.gmail_msg_id)}`} className="rounded-md bg-red-600 px-2 py-0.5 text-[12px] font-semibold text-white hover:bg-red-700">Create enquiry</Link>
                      <button formAction={dismissMail} name="email" value={h.gmail_msg_id} className="rounded-md border border-red-200 bg-white px-2 py-0.5 text-[12px] font-semibold text-red-700 hover:bg-red-50">Delete</button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </form>
        )}
      </section>
    </>
  );
}
