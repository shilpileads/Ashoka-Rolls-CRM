import Link from "@/components/NoPrefetchLink";
import MadeFromBox from "@/components/MadeFromBox";
import InternalNote from "@/components/InternalNote";
import { shownNo } from "@/lib/enqno";
import { notFound, redirect } from "next/navigation";
import { one, query } from "@/lib/db";
import { deleteUnsentRevision, sendQuote } from "@/lib/actions";
import LinkedDocs from "@/components/LinkedDocs";
import { linkedFor } from "@/lib/linked";
import QuoteJourney from "@/components/QuoteJourney";
import MailContactAdd from "@/components/MailContactAdd";
import MailRecipients from "@/components/MailRecipients";
import MailBody from "@/components/MailBody";
import { trailOptions } from "@/lib/mailTrail";
import MailThreadChoice from "@/components/MailThreadChoice";
import { gmailConfigured, SEND_AS } from "@/lib/gmail";
import PrintButton from "@/components/PrintButton";
import { btnGhost, fmtDate, inputCls } from "@/components/ui";
import { inrPlain } from "@/lib/costing";
import { usdFmt } from "@/lib/currency";
import { printLines } from "@/lib/quoteLines";
import { ensureQuoteExtras } from "@/lib/quoteExtras";
import { quoteBarData } from "@/lib/quoteBar";

interface Q {
  id: number; quote_no: string; revision: number; quote_date: string; enquiry_id: number; status: string;
  attn: string | null; salutation: string | null; subtotal: number; gst_pct: number;
  validity: string | null; delivery: string | null; rate_terms: string | null; payment_terms: string | null; extra_terms: string | null;
  revision_reason: string | null; pdf_url: string | null; email_link: string | null;
  unit_name: string | null; unit_address: string | null; unit_gst: string | null; unit_email: string | null; unit_phone: string | null;
  client_name: string; client_address: string | null; city: string | null; state: string | null; enquiry_no: string;
  contact_email: string | null; sent_to: string | null; approval_note: string | null; approved_by_name: string | null;
  approved_at: string | null; handed_at: string | null; handed_via: string | null; handed_to_name: string | null;
  sent_at: string | null; sent_via: string | null; emailed_at: string | null; enquiry_manager_id: number | null;
  md_shared_at: string | null; mgr_shared_at: string | null; md_ok_via: string | null; ai_notes: string | null; is_test: boolean; own_pdf: boolean;
  sales_name: string | null; sales_phone: string | null; in_tally: boolean; client_id: number;
}

const VIA: Record<string, string> = { whatsapp: "WhatsApp", email: "email", in_person: "in person", manager_whatsapp: "WhatsApp", manager_email: "his own email", manager_other: "other", email_official: "marketing@ email", manual: "marked manually" };
const when = (d: string | null) => (d ? fmtDate(d) : "");

export default async function QuoteView({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const id = parseInt((await params).id, 10);
  const sp = await searchParams;
  const err = sp.err;
  const draft = sp.draft === "1";
  const mailNote = draft ? ((await ensureQuoteExtras().then(() => one<{ n: string | null }>("SELECT mail_note AS n FROM quotes WHERE id=$1", [id])).catch(() => null))?.n ?? null) : null;
  // reply all: whoever wrote the client's newest mail goes To, everyone else who was on it goes Cc, ticked automatically
  const bar = draft ? await quoteBarData(id).catch(() => null) : null;
  const sp2 = (t: string | null | undefined) => (t ?? "").split(/[,;\s]+/).filter((x) => x.includes("@"));
  const replyTo = bar ? [...bar.people.filter((p) => p.main).map((p) => p.email), ...sp2(bar.toDefault)] : [];
  const replyCc = bar ? [...bar.people.filter((p) => p.on_enq && !p.main).map((p) => p.email), ...sp2(bar.ccDefault)].filter((x) => !replyTo.some((t) => t.toLowerCase() === x.toLowerCase())) : [];
  const storedDrivePdf = await one<{ id: number }>(
    "SELECT id FROM generated_pdf_files WHERE entity_type='quote' AND entity_id=$1 ORDER BY created_at DESC, id DESC LIMIT 1",
    [id],
  );
  const q = await one<Q>(
    `SELECT q.id, q.quote_no, q.revision, q.quote_date::text AS quote_date, q.enquiry_id, q.status, q.attn, q.salutation,
            q.subtotal::float8 AS subtotal, q.gst_pct::float8 AS gst_pct, q.validity, q.delivery, q.rate_terms, q.payment_terms, q.extra_terms,
            q.revision_reason, q.pdf_url, q.email_link,
            u.name AS unit_name, u.address AS unit_address, u.gst_no AS unit_gst, u.email AS unit_email, u.phone AS unit_phone,
            c.name AS client_name, c.address AS client_address, c.city, c.state, COALESCE(NULLIF(e.client_ref,''), left(regexp_replace(COALESCE(e.subject,''), '[ ]*[|].*$', ''), 50), 'Enquiry') AS enquiry_no,
            ct.email AS contact_email, q.sent_to, q.approval_note, ab.name AS approved_by_name,
            q.approved_at::text AS approved_at, q.handed_at::text AS handed_at, q.handed_via, hm.name AS handed_to_name,
            q.sent_at::text AS sent_at, q.sent_via, q.emailed_at::text AS emailed_at, e.sales_manager_id AS enquiry_manager_id,
            q.md_shared_at::text AS md_shared_at, q.mgr_shared_at::text AS mgr_shared_at, q.md_ok_via, q.ai_notes, q.is_test, q.own_pdf, q.sales_name, q.sales_phone, COALESCE(c.in_tally, false) AS in_tally, c.id AS client_id
     FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id LEFT JOIN units u ON u.id=q.unit_id
     LEFT JOIN contacts ct ON ct.id=e.contact_id LEFT JOIN app_users ab ON ab.id=q.approved_by LEFT JOIN app_users hm ON hm.id=q.handed_to
     WHERE q.id=$1`, [id]);
  if (!q) notFound();
  // not sent yet: the quotation page IS the editor, with the download / WhatsApp / approve / send bar on top
  if (!q.sent_at && !q.own_pdf && q.status !== "sent" && q.status !== "rejected" && q.status !== "superseded") redirect(`/enquiries/${q.enquiry_id}/quote?edit=${id}${err ? `&err=${encodeURIComponent(err)}` : ""}`);
  const lines = await query<{ line_no: number; description: string; qty: number; unit_price: number; dia: string | null; fl: string | null }>(
    "SELECT l.line_no, l.description, l.qty, l.unit_price::float8 AS unit_price, r.dia::text AS dia, r.fl::text AS fl FROM quote_lines l LEFT JOIN enquiry_rolls r ON r.id=l.roll_id WHERE l.quote_id=$1 ORDER BY l.line_no", [id]);
  const versions = await query<{ id: number; quote_no: string; revision: number; quote_date: string; status: string; subtotal: number; sent_at: string | null; revision_reason: string | null }>(
    "SELECT id, quote_no, revision, quote_date::text AS quote_date, status, subtotal::float8 AS subtotal, sent_at::text AS sent_at, revision_reason FROM quotes WHERE enquiry_id=$1 AND quote_no=$2 AND NOT is_test ORDER BY revision, id", [q.enquiry_id, q.quote_no]);
  const people = await query<{ id: number; name: string | null; designation: string | null; email: string; main: boolean; on_enq: boolean }>(
    `SELECT ct.id, ct.name, ct.designation, ct.email, (ct.id=e.contact_id) AS main,
            (ct.id=e.contact_id OR EXISTS (SELECT 1 FROM enquiry_contacts x WHERE x.enquiry_id=e.id AND x.contact_id=ct.id)) AS on_enq
     FROM enquiries e JOIN contacts ct ON ct.client_id=e.client_id
     WHERE e.id=$1 AND COALESCE(ct.email,'')<>'' AND ct.email !~* '(credflow|ashokaroll|amdllp|mailer-daemon|noreply|no-reply)'
     ORDER BY main DESC, on_enq DESC, (ct.name IS NULL), ct.name LIMIT 200`, [q.enquiry_id]);
  const trailInfo = draft ? await trailOptions(q.enquiry_id).catch(() => ({ options: [], others: [], defaultKey: "none" })) : { options: [], others: [], defaultKey: "none" };
  const email2s = await query<{ name: string | null; designation: string | null; email: string; on_enq: boolean }>("SELECT ct.name, ct.designation, ct.email2 AS email, (ct.id=e.contact_id OR EXISTS (SELECT 1 FROM enquiry_contacts x WHERE x.enquiry_id=e.id AND x.contact_id=ct.id)) AS on_enq FROM contacts ct JOIN enquiries e ON e.client_id=ct.client_id WHERE e.id=$1 AND COALESCE(ct.email2,'')<>''", [q.enquiry_id]);
  const md = await one<{ id: number; name: string; phone: string | null }>("SELECT id, name, phone FROM app_users WHERE role='admin' AND active ORDER BY (name ILIKE 'mohit%') DESC, id LIMIT 1");
  const mgr = q.enquiry_manager_id ? await one<{ id: number; name: string; phone: string | null }>("SELECT id, name, phone FROM app_users WHERE id=$1", [q.enquiry_manager_id]) : undefined;
  const madeFrom = (await one<{ made_from: string | null }>("SELECT made_from FROM quotes WHERE id=$1", [id]))?.made_from ?? null;
  const addr = [q.client_address, q.city, q.state].filter(Boolean).join(", ");
  const unsentApp = !q.sent_at && q.status !== "sent" && !q.own_pdf;
  const sentOut = !!q.sent_at || q.status === "sent";
  const total = q.subtotal;
  const printed = await printLines(id);
  const usd = !!printed[0]?.usd;
  const inUsd = new Map(printed.map((x) => [x.line_no, x.unit_price]));
  const emailed = !!q.emailed_at;
  const steps = [
    { key: "prepared", label: "Prepared", done: true, note: when(q.quote_date) },
    { key: "mgr", label: "Sent to manager", done: !!q.handed_at || !!q.mgr_shared_at, note: q.handed_at || q.mgr_shared_at ? `${q.handed_to_name ?? mgr?.name ?? ""} · ${when(q.handed_at ?? q.mgr_shared_at)}` : (mgr?.name ?? q.sales_name ?? "") },
    { key: "md", label: "Sent to MD", done: !!q.md_shared_at || !!q.approved_at, note: q.md_shared_at ? `${md?.name ?? "MD"} · ${when(q.md_shared_at)}` : (md?.name ?? "") },
    { key: "approve", label: "MD approved", done: !!q.approved_at, note: q.approved_at ? `${q.approved_by_name ?? ""} · ${when(q.approved_at)}` : "" },
    { key: "draft", label: "Draft email", done: emailed || draft, note: draft && !emailed ? "open below" : "" },
    { key: "send", label: "Email sent", done: emailed || sentOut, note: emailed ? `${when(q.emailed_at)}${q.sent_to ? " · " + q.sent_to : ""}` : q.sent_at ? `${VIA[q.sent_via ?? ""] ?? q.sent_via ?? "sent"} · ${when(q.sent_at)}` : "" },
  ];
  const canRevise = true;

  return (
    <>
      <div className="no-print mb-4 space-y-3">
        {err && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{err}</div>}

        <div className="rounded-xl border border-stone-300 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-bold uppercase tracking-wide text-stone-600">Quotation {q.revision > 0 ? `· Revision ${q.revision}` : "· Original"} · {when(q.quote_date)}</div>
              <div className="text-2xl font-semibold text-stone-950">{q.quote_no}</div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="text-2xl font-semibold text-stone-950">{q.client_name}</span>
                <span className={`rounded px-2 py-0.5 text-[12px] font-bold ${q.in_tally ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}>{q.in_tally ? "CLIENT" : "LEAD"}</span>
                {addr ? <span className="text-[14px] text-stone-800">{[q.city, q.state].filter(Boolean).join(", ") || addr}</span> : null}
              </div>
              <div className="mt-2 space-y-0.5 text-[14px] text-stone-950">
                {lines.map((l) => (
                  <div key={l.line_no}>{l.description.split("\n")[0]}{l.dia || l.fl ? <span className="text-stone-700"> · {l.dia ? `Ø${Number(l.dia)}` : ""}{l.fl ? ` × ${Number(l.fl)} mm` : ""}</span> : null} · {Number(l.qty)} × ₹{inrPlain(l.unit_price)}</div>
                ))}
              </div>
              <div className="mt-2 text-[17px] text-stone-950"><b>{usd ? <>{usdFmt(printed.reduce((a, x) => a + x.qty * x.unit_price, 0))} <span className="text-[13px] font-normal text-stone-700">(₹{inrPlain(total)})</span></> : <>₹{inrPlain(total)}</>}</b></div>
              <div className="mt-1 text-[13px] text-stone-800">
                {(mgr?.name ?? q.sales_name) ? <>Sales manager: <b>{mgr?.name ?? q.sales_name}</b> · </> : null}
                <Link href={`/enquiries/${q.enquiry_id}`} className="underline hover:text-red-700">Enquiry{shownNo(q.enquiry_no) ? `: ${shownNo(q.enquiry_no)}` : ""}</Link>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <PrintButton label="Print" href={`/quotes/${q.id}/pdf`} />
              {storedDrivePdf && <a className={btnGhost} href={`/api/generated-pdf/quote/${q.id}`} target="_blank" rel="noreferrer">Stored PDF</a>}
              <a className={btnGhost} href={`/quotes/${q.id}/pdf`} target="_blank">PDF</a>
              <a className={btnGhost} href={`/quotes/${q.id}/pdf?dl=1`} download title="Saves the quotation PDF to your computer">Download PDF</a>
              {unsentApp
                ? <Link className={btnGhost} title="Not sent yet: change anything in it, same number" href={`/enquiries/${q.enquiry_id}/quote?edit=${q.id}`}>Edit quotation</Link>
                : null}
              {canRevise && <Link className="rounded-md bg-red-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-red-700" title="The sent quotation stays as it was. This opens an exact copy to correct, and saves it as the next revision." href={`/enquiries/${q.enquiry_id}/quote?revise=${q.id}`}>Revise quotation</Link>}
              {!q.own_pdf && <Link className={btnGhost} href={`/quotes/${q.id}/review`}>Inputs &amp; formulas</Link>}
            </div>
          </div>
        </div>

        <MadeFromBox quoteId={q.id} value={madeFrom} />
        <InternalNote quoteId={q.id} initial={(await one<{ n: string | null }>("SELECT internal_notes AS n FROM quotes WHERE id=$1", [q.id]))?.n ?? ""} />

        {q.ai_notes && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            <div className="font-semibold">Please check before it goes anywhere:</div>
            <ul className="ml-5 mt-1 list-disc">{q.ai_notes.split("\n").map((n) => <li key={n}>{n}</li>)}</ul>
          </div>
        )}

        <LinkedDocs l={(await linkedFor([q.enquiry_id])).get(q.enquiry_id)} />
        <QuoteJourney quoteId={q.id} steps={steps} draftHref={`/quotes/${q.id}?draft=1#mail`} />
        {q.approval_note && !sentOut && <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800"><b>{q.approved_by_name ?? "Approver"}:</b> {q.approval_note}</div>}

        {draft && (
          <form id="mail" action={sendQuote} className="space-y-2 rounded-xl border border-stone-300 bg-white p-4 shadow-sm">
            <input type="hidden" name="id" value={q.id} />
            {emailed && <input type="hidden" name="resend" value="1" />}
            <h2 className="text-sm font-semibold text-stone-950">Email to the client from {SEND_AS}{emailed ? " (it already went: this sends it again, nothing else changes)" : ""}</h2>
            {!gmailConfigured() && <div className="rounded-md bg-amber-50 p-2 text-xs text-amber-800">Gmail is not connected yet, so Send will not work.</div>}
            <MailRecipients
              defaultTo={replyTo.length ? [...new Set(replyTo)].join(", ") : (q.contact_email ?? people.find((p) => p.main)?.email ?? (people.length === 1 && email2s.length <= 1 ? people[0].email : ""))}
              defaultCc={[...new Set(replyCc)].join(", ")}
              people={[...people.map((p) => ({ email: p.email, name: p.name, designation: p.designation, on: p.on_enq })), ...email2s.map((p) => ({ email: p.email, name: p.name, designation: p.designation, on: p.on_enq }))]} />
            <MailContactAdd clientId={q.client_id} />
            <MailThreadChoice defaultKey={mailNote && trailInfo.options.some((o) => o.key === "client") ? "client" : trailInfo.defaultKey} others={trailInfo.others.map((o) => ({ key: o.key, subject: o.subject, title: "", hint: `${o.subject}${o.about ? " · from " + o.about : ""}${o.sentAt ? " · " + fmtDate(o.sentAt.slice(0, 10)) : ""}` }))} fallbackSubject={`Quotation ${q.quote_no}${q.revision > 0 ? " (Revised)" : ""} — ${q.client_name}`}
              options={trailInfo.options.map((o) => ({ key: o.key, subject: o.subject, title: o.key === "client" ? "The client's newest mail" : "The earlier quotation thread", hint: `${o.subject}${o.about ? " · from " + o.about : ""}${o.sentAt ? " · " + fmtDate(o.sentAt.slice(0, 10)) : ""}` }))} />
            <MailBody quoteId={q.id} initial={mailNote ? mailNote : [
              q.salutation ?? "Dear Sir,", "",
              `Please find attached our ${q.revision > 0 ? "revised " : ""}quotation ${q.quote_no} dated ${fmtDate(q.quote_date)} for:`, "",
              ...lines.map((l) => `${l.line_no}. ${l.description.split("\n")[0]}${l.dia || l.fl ? ` - ${l.dia ? `Dia ${Number(l.dia)}` : ""}${l.fl ? ` x ${Number(l.fl)} mm` : ""}` : ""} - Qty ${Number(l.qty)}`), "",
              "Kindly go through the attached document for full specifications, pricing and terms. Do let us know if you need any clarification.", "",
              "We appreciate the opportunity to quote and look forward to your valuable order.", "",
              "Thanks & Regards,", "Ashoka Rolls LLP",
            ].join("\n")} />
            <div className="rounded-md bg-amber-50 px-3 py-1.5 text-[12.5px] text-amber-900">This is a draft. Nothing goes until you press <b>Send email</b>.</div>
            <button disabled={!gmailConfigured()} className="rounded-md bg-red-600 px-4 py-2 text-sm font-semibold text-white enabled:hover:bg-red-700 disabled:opacity-40">Send email</button>
          </form>
        )}
        {emailed && q.sent_to && <div className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900">Emailed to {q.sent_to}{q.email_link ? <> — <a className="underline" href={q.email_link} target="_blank">open email</a></> : null}</div>}

        {versions.length > 1 && (
          <div className="rounded-xl border border-stone-300 bg-white p-4 shadow-sm">
            <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-stone-600">All versions of {q.quote_no}</div>
            <table className="w-full text-[13.5px] text-stone-950">
              <tbody>
                {versions.map((v) => (
                  <tr key={v.id} className={`border-t border-stone-200 first:border-0 ${v.id === q.id ? "bg-stone-50 font-semibold" : ""}`}>
                    <td className="py-1.5 pr-3">{v.revision > 0 ? `Revision ${v.revision}` : "Original"}</td>
                    <td className="py-1.5 pr-3">{when(v.quote_date)}</td>
                    <td className="py-1.5 pr-3">₹{inrPlain(v.subtotal)}</td>
                    <td className="py-1.5 pr-3 capitalize">{v.status.replace("_", " ")}</td>
                    <td className="py-1.5 pr-3 text-stone-700">{v.revision_reason ?? ""}</td>
                    <td className="py-1.5 text-right">
                      {v.id === q.id ? <span className="text-stone-600">this one</span> : <Link href={`/quotes/${v.id}`} className="underline hover:text-red-700">open</Link>}
                      {v.revision > 0 ? <Link href={`/quotes/${v.id}/changes`} className="ml-3 underline hover:text-red-700">what changed</Link> : null}
                      {v.revision > 0 && !v.sent_at && v.status !== "sent" && v.id === q.id ? (
                        <details className="relative ml-3 inline-block">
                          <summary className="inline cursor-pointer list-none text-red-700 underline [&::-webkit-details-marker]:hidden">delete</summary>
                          <form action={deleteUnsentRevision} className="absolute right-0 top-6 z-20 w-72 rounded-lg border border-red-300 bg-white p-3 text-left text-[13px] font-normal shadow-xl">
                            <input type="hidden" name="id" value={q.id} />
                            <div className="mb-2">Delete Revision {q.revision}? It was never sent. The version before it becomes live again.</div>
                            <button className="rounded-md bg-red-600 px-3 py-1.5 font-semibold text-white hover:bg-red-700">Yes, delete it</button>
                          </form>
                        </details>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {q.own_pdf ? (
        <div className="mx-auto max-w-[900px]">
          <div className="mb-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[13px] text-sky-900">This quotation was made outside the app. Below is the exact PDF that was made and sent, not a rebuilt copy.</div>
          <iframe src={`/quotes/${q.id}/pdf`} title={q.quote_no} className="h-[1250px] w-full rounded-lg border border-stone-300 bg-white" />
        </div>
      ) : (
      <article className="mx-auto max-w-[800px] rounded-lg border border-stone-200 bg-white p-8 text-[13px] leading-relaxed shadow-sm print:border-0 print:p-0 print:shadow-none">
        <header className="flex items-start justify-between border-b-2 border-red-600 pb-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.jpg" alt="Ashoka Rolls" className="h-14 w-auto" />
          <div className="text-right text-[11px] text-stone-600">
            <div className="font-semibold text-stone-800">Ashoka Rolls LLP</div>
            <div>GST No. {q.unit_gst}</div>
            <div className="max-w-[280px]">{q.unit_address}</div>
            <div>E-Mail: {q.unit_email} · www.ashokarolls.com</div>
            <div>Phone: {q.unit_phone}</div>
          </div>
        </header>

        <h1 className="my-4 text-center text-lg font-bold tracking-wide">QUOTATION</h1>

        <div className="flex justify-between">
          <div>
            <div>To,</div>
            <div className="font-semibold">M/s. {q.client_name}</div>
            {addr && <div className="max-w-[360px] text-stone-600">{addr}</div>}
            {q.attn && <div className="mt-1">Kind Attn.: {q.attn}</div>}
          </div>
          <div className="text-right">
            <div><span className="text-stone-500">Quotation No.</span> <b>{q.quote_no}</b></div>
            <div><span className="text-stone-500">Dated</span> <b>{fmtDate(q.quote_date)}</b></div>
            {q.revision > 0 && <div className="text-xs text-red-700">Revised quotation (Rev {q.revision}){q.revision_reason ? ` — ${q.revision_reason}` : ""}</div>}
          </div>
        </div>

        <p className="mt-4">{q.salutation ?? "Dear Sir,"}</p>
        <p>With reference to the discussion, we had with your good self, we are pleased to quote our best rates for following Rolls as below:-</p>

        <table className="mt-3 w-full border-collapse border border-stone-400 text-[12.5px]">
          <thead>
            <tr className="bg-stone-100">
              <th className="border border-stone-400 p-1.5 text-left">S. No.</th>
              <th className="border border-stone-400 p-1.5 text-left">Particulars</th>
              <th className="border border-stone-400 p-1.5">Qty in Nos.</th>
              <th className="border border-stone-400 p-1.5 text-right">{usd ? "Price in USD" : "Price in Rs."}</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.line_no}>
                <td className="border border-stone-400 p-1.5 align-top">{l.line_no}.</td>
                <td className="border border-stone-400 p-1.5 whitespace-pre-line">{l.description}</td>
                <td className="border border-stone-400 p-1.5 text-center align-top">{String(l.qty).padStart(2, "0")}</td>
                <td className="border border-stone-400 p-1.5 text-right align-top">{usd ? `${usdFmt(inUsd.get(l.line_no) ?? 0)} Each` : <>{inrPlain(l.unit_price)}/- Each</>}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-3">
          <div className="font-semibold">Terms & Conditions:</div>
          <ul className="ml-5 list-disc">
            {q.validity && <li><b>Validity:</b> {q.validity}</li>}
            {q.delivery && <li><b>Delivery:</b> {q.delivery}</li>}
            {q.rate_terms && <li><b>Rate:</b> {q.rate_terms}</li>}
            <li><b>GST:</b> {q.gst_pct}% Extra</li>
            {q.payment_terms && <li><b>Payment:</b> {q.payment_terms}</li>}
            {q.extra_terms && <li className="whitespace-pre-line">{q.extra_terms}</li>}
          </ul>
        </div>


        <p className="mt-6">We hope our offer meets your requirement and look forward to your valued order.</p>
        <p className="mt-4">Thanking you,<br />For <b>Ashoka Rolls LLP</b></p>
      </article>
      )}
    </>
  );
}
