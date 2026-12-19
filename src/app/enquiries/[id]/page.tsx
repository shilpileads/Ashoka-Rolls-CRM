import { Fragment } from "react";
import { madeFromText } from "@/lib/madeFrom";
import CostingStrip from "@/components/costdash/CostingStrip";
import { shortQuoteNo } from "@/lib/enqno";
import { PoCheckMenu, type PoCand } from "@/components/PoCheckMenu";
import { QuoteSheet } from "@/components/QuoteSheet";
import { trailFor } from "@/lib/trail";
import { routeLabel } from "@/lib/mailRoute";
import Link from "@/components/NoPrefetchLink";
import { notFound } from "next/navigation";
import { getEnquiry, listSalesManagers } from "@/lib/data";
import { query } from "@/lib/db";
import {
  addDocument, addInvoice, addPI, addPO, linkPO, addPayment, addRoll, deleteEnquiry, markLost, reopen, updateEnquiry, updateEnquiryDetails, saveNotes, markLatestQuoteSent,
} from "@/lib/actions";
import { readRollsFromMail } from "@/lib/mailActions";
import { addrLabel, listAddresses } from "@/lib/addresses";
import RollForm from "@/components/RollForm";
import { getRollOptions } from "@/lib/rollOptions";
import { rollsFromMailTable, saveRoll, saveRollTable } from "@/lib/rollActions";
import RollTable from "@/components/RollTable";
import { rollsFromTable } from "@/lib/rollTable";
import { FIELDS } from "@/lib/rollSpec";
import { Card, Field, StageBadge, btnCls, btnGhost, fmtDate, inputCls, money } from "@/components/ui";
import EditCell from "@/components/EditCell";
import ConfirmForm from "@/components/ConfirmForm";
import MergeEnquiry from "@/components/MergeEnquiry";
import { STAGES, typeLabel } from "@/lib/stages";
import { DOC_LABEL, DOC_ORDER, docHref } from "@/lib/files";
import { SECTIONS } from "@/lib/seed";
import MailBrief from "@/components/MailBrief";
import AddContact from "@/components/AddContact";
import CompanyResearch from "@/components/CompanyResearch";
import Journey from "@/components/desk/Journey";
import { companyJourney } from "@/lib/deskJourney";
import { txnSummary } from "@/lib/quoteNo";
import AddFilesBox from "@/components/AddFilesBox";
import AddToOrder from "@/components/AddToOrder";
import { NOT_BLANK_ROLL } from "@/lib/blankRoll";

type Row = Record<string, unknown>;
const J = ["enquiry", "quoted", "revised", "po", "pi", "invoiced", "paid"];

function Add({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="mt-3 rounded-lg border border-dashed border-stone-300 p-3">
      <summary className="cursor-pointer text-sm font-medium text-red-700">{title}</summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

const ROLLGRID = "grid gap-x-3 break-words md:grid-cols-[5.5rem_minmax(0,1.3fr)_2.5rem_7.5rem_minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1.2fr)]";
/** The shell, shaft, bearing and surface details of a roll, in one short line. */
const details = (r: Record<string, unknown>) => {
  const n = (x: unknown) => (x !== null && x !== undefined && x !== "" ? String(x) : "");
  const parts = [
    n(r.shell_od) || n(r.shell_thk) ? `Shell Ø${n(r.shell_od) || "?"} × ${n(r.shell_thk) || "?"} thk` : "",
    n(r.shaft_od) ? `Shaft Ø${n(r.shaft_od)}${n(r.shaft_len) ? ` × ${n(r.shaft_len)}` : ""}` : "",
    n(r.bearing_no) ? `Bearing ${n(r.bearing_no)}` : "", n(r.bearing_centre) ? `centres ${n(r.bearing_centre)}` : "",
    n(r.coating_thickness) ? `Coating ${n(r.coating_thickness)} mm` : "", n(r.hardness) ? n(r.hardness) : "", n(r.shell_material) ? n(r.shell_material) : "",
  ].filter(Boolean);
  return parts.join(" · ");
};

export default async function EnquiryPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id: idStr } = await params;
  const editing = (await searchParams).edit === "1";
  const id = parseInt(idStr, 10);
  const e = await getEnquiry(id);
  if (!e) notFound();

  const [users, rolls, quotes, pos, pis, invs, pays, docs, acts, contact, client] = await Promise.all([
    listSalesManagers(),
    query<Row>(`SELECT * FROM enquiry_rolls WHERE enquiry_id=$1 AND ${NOT_BLANK_ROLL()} ORDER BY line_no`, [id]),
    query<Row>(`SELECT q.id, q.made_from, q.working_sheet_url, q.working_note, q.quote_no, q.revision, q.quote_date::text AS quote_date, q.status, q.subtotal::float8 AS subtotal, q.gst_pct::float8 AS gst_pct, q.sent_at::text AS sent_at, q.pdf_url,
                       q.approved_at::text AS approved_at, q.handed_at::text AS handed_at, q.handed_via, q.sent_via, q.emailed_at::text AS emailed_at,
                       (SELECT u.name FROM app_users u WHERE u.id=q.handed_to) AS handed_to_name
                FROM quotes q WHERE q.enquiry_id=$1 ORDER BY q.revision, q.id`, [id]),
    query<Row>("SELECT id, po_no, so_no, received_via, po_date::text AS po_date, order_type, value::float8 AS value, pdf_url, quote_id FROM purchase_orders WHERE enquiry_id=$1 ORDER BY id", [id]),
    query<Row>("SELECT id, pi_no, pi_date::text AS pi_date, amount::float8 AS amount, advance_received::float8 AS advance_received, pdf_url, (SELECT count(*)::int FROM pi_lines l WHERE l.pi_id=proforma_invoices.id) AS nlines, sent_via, revision FROM proforma_invoices WHERE enquiry_id=$1 ORDER BY pi_no, revision, id", [id]),
    query<Row>("SELECT id, invoice_no, invoice_date::text AS invoice_date, amount::float8 AS amount, pdf_url, (SELECT count(*)::int FROM invoice_lines l WHERE l.invoice_id=invoices.id) AS nlines, tally_guid IS NOT NULL AS in_tally FROM invoices WHERE enquiry_id=$1 ORDER BY id", [id]),
    query<Row>("SELECT id, paid_on::text AS paid_on, amount::float8 AS amount, mode, reference FROM payments WHERE enquiry_id=$1 ORDER BY id", [id]),
    query<Row>("SELECT id, kind, name, url, gmail_msg_id FROM documents WHERE enquiry_id=$1 ORDER BY id DESC", [id]),
    query<Row>(`SELECT a.at::text AS at, a.action, a.detail, u.name AS who FROM activity a LEFT JOIN app_users u ON u.id=a.by_user WHERE a.enquiry_id=$1 ORDER BY a.id DESC LIMIT 30`, [id]),
    query<Row>("SELECT c.name, c.designation, c.email, c.phone FROM contacts c JOIN enquiries e ON e.contact_id=c.id WHERE e.id=$1", [id]),
    query<Row>("SELECT name, city, state, industry, customer_type, in_tally FROM clients WHERE id=$1", [e.client_id]),
  ]);

  const rollOpts = await getRollOptions();
  const norm = (x: unknown) => String(x ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const drawingDocs = docs.filter((d) => /\.(pdf|dwg|dxf|png|jpe?g|tiff?)$/i.test(String(d.name ?? "")));
  const mails = await query<Row>(
    `SELECT m.gmail_msg_id, m.sent_at::text AS sent_at, m.direction, m.from_addr, m.subject, m.classification, m.ai_verdict, m.to_addr, m.cc_addr, m.mailbox, m.arrived_to, m.body_text, m.body_html,
            (SELECT json_agg(json_build_object('id', a.id, 'name', a.filename, 'path', a.saved_path) ORDER BY a.id)
               FROM email_attachments a WHERE a.email_key = m.gmail_msg_id) AS atts
     FROM emails m WHERE m.enquiry_id=$1 ORDER BY m.sent_at ASC NULLS LAST LIMIT 200`, [id]);

  // everyone linked to this enquiry besides the main contact (the challan's people among them)
  const linked = await query<Row>("SELECT ct.id, ct.name, ct.designation, ct.email, ct.phone, x.role FROM enquiry_contacts x JOIN contacts ct ON ct.id=x.contact_id JOIN enquiries en ON en.id=x.enquiry_id WHERE x.enquiry_id=$1 AND ct.id IS DISTINCT FROM en.contact_id ORDER BY ct.id", [id]);
  const allContacts = editing ? await query<Row>("SELECT id, name, designation, email FROM contacts WHERE client_id=$1 ORDER BY is_primary DESC, (name IS NULL), name LIMIT 60", [e.client_id]) : [];
  const allClients = editing ? await query<Row>("SELECT name FROM clients WHERE NOT hidden AND NOT not_a_company UNION SELECT a.alias FROM client_aliases a ORDER BY 1") : [];
  const clientAddrs = await listAddresses(e.client_id);
  const enqAddr = clientAddrs.find((a) => a.id === ((e as unknown as Row).address_id as number | null)) ?? clientAddrs[0];
  const reached = Math.max(0, J.indexOf(e.stage));
  const savedMessage = (await query<{ m: string | null }>("SELECT client_message AS m FROM enquiries WHERE id=$1", [id]))[0]?.m ?? null;
  const full = e as unknown as Row;
  const clientQuotes = await query<{ id: number; quote_no: string; revision: number; quote_date: string; subtotal: number; enquiry_id: number; ref: string | null }>(
    `SELECT q.id, q.quote_no, q.revision, q.quote_date::text AS quote_date, q.subtotal::float8 AS subtotal, q.enquiry_id, e2.ref
     FROM quotes q JOIN enquiries e2 ON e2.id=q.enquiry_id
     WHERE e2.client_id=(SELECT client_id FROM enquiries WHERE id=$1) AND NOT q.is_test AND q.status<>'superseded'
     ORDER BY q.quote_date DESC, q.id DESC LIMIT 40`, [id]);
  Object.assign(full, (await query<Row>("SELECT source, client_ref, missing_details, details_asked, remarks, lost_reason, subject, contact_id, no_enquiry_on_file, address_id FROM enquiries WHERE id=$1", [id]))[0] ?? {}); // the fields the page reads straight from the enquiry
  const trail = (await trailFor([id])).get(id);
  const journeyRow = (await companyJourney(e.client_id, 1, id))[0];
  const openMore = (await searchParams).open === "order";
  const rollMsg = (await searchParams).rollmsg ?? null;
  // a roller table written in the client's mail (read as written, row by row)
  const mailTable = mails.filter((m) => m.direction === "in").map((m) => rollsFromTable(m.body_html as string | null)).find((t) => t.length) ?? [];
  const lastRead = acts.find((a) => /^(Rolls read|Rollers saved|Roll updated)/.test(String(a.action)));
  const basicRead = String(lastRead?.action ?? "") === "Rolls read from the mail";
  const str = (x: unknown) => (x === null || x === undefined ? "" : String(x));
  const tableRows = (rolls as Row[]).map((r) => ({ id: Number(r.id), roll_type: str(r.roll_type), job_kind: str(r.job_kind), is_new: r.work_kind ? r.work_kind === "new_roll" : e.enquiry_type === "new_roll",
    dia: str(r.dia), fl: str(r.fl), bearing_centre: str(r.bearing_centre), qty: str(r.qty ?? 1), repair_work: str(r.repair_work), other_spec: str(r.other_spec) }));
  const lastQuote = quotes[quotes.length - 1];
  const txn = txnSummary((quotes as Row[]).map((q) => q.quote_no as string | null), (pis as Row[]).map((p) => p.pi_no as string | null));
  // the mail this enquiry was made from: its briefing and the web research on the company stay with the enquiry
  const srcMail = (await query<{ gmail_msg_id: string }>("SELECT gmail_msg_id FROM emails WHERE enquiry_id=$1 AND direction='in' AND (lower(classification)='enquiry' OR ai_verdict='enquiry') ORDER BY sent_at LIMIT 1", [id]))[0]?.gmail_msg_id ?? null;

  return (
    <>
      {(() => {
        const R = rolls as Row[];
        // headline: the rollers (name × qty), never the company
        const byName = new Map<string, number>();
        for (const r of R) { const k = String(r.roll_type ?? "").trim(); if (k) byName.set(k, (byName.get(k) ?? 0) + (Number(r.qty) || 1)); }
        const title = byName.size > 3 ? `${[...byName.values()].reduce((a, b) => a + b, 0)} rollers` : byName.size ? [...byName].map(([k, n]) => `${k} × ${n}`).join(" + ") : (String(full.subject ?? "").trim() || String(e.enquiry_no));
        const kind = `${typeLabel(e.enquiry_type)}${e.jobwork_types ? " · " + e.jobwork_types : ""}`;
        const place = enqAddr ? addrLabel(enqAddr) : [client[0]?.city, client[0]?.state].filter(Boolean).join(", ");
        const isClient = !!client[0]?.in_tally; // a client = in Tally; every other company is a prospect
        const mgrName = users.find((u) => u.id === e.sales_manager_id)?.name ?? null;
        const lostNow = e.status === "lost";
        const hasQ = quotes.length > 0, sentQ = quotes.some((q) => q.sent_at || q.status === "sent");
        const firstQ = quotes[0], firstSent = quotes.find((q) => q.sent_at);
        // the journey is read from what is recorded, never typed in
        const steps: { label: string; done: boolean; date: string | null }[] = [
          { label: "Enquiry", done: true, date: String(e.enquiry_date) },
          { label: "Quotation made", done: hasQ, date: firstQ ? String(firstQ.quote_date) : null },
          { label: "Sent to client", done: sentQ, date: firstSent?.sent_at ? String(firstSent.sent_at) : null },
          { label: "PO received", done: pos.length > 0, date: pos[0]?.po_date ? String(pos[0].po_date) : null },
          { label: "PI", done: pis.length > 0, date: pis[0]?.pi_date ? String(pis[0].pi_date) : null },
          { label: "Invoiced", done: invs.length > 0, date: invs[0]?.invoice_date ? String(invs[0].invoice_date) : null },
          { label: "Paid", done: pays.length > 0, date: pays[0]?.paid_on ? String(pays[0].paid_on) : null },
        ];
        const nowIdx = lostNow ? -1 : steps.findIndex((s) => !s.done);
        const nextBtn: React.ReactNode = lostNow || nowIdx < 0 ? null
          : nowIdx === 1 ? <Link className={btnCls} href={`/enquiries/${id}/quote`}>Make quotation</Link>
          : nowIdx === 2 ? <form action={markLatestQuoteSent}><input type="hidden" name="enquiry_id" value={id} /><button className={btnCls}>Mark as sent</button></form>
          : nowIdx === 3 ? <Link className={btnCls} href={`/po/new?enquiry=${id}&back=/enquiries/${id}`}>Upload PO</Link>
          : nowIdx === 4 ? <Link className={btnCls} href={`/pi/new?enquiry=${id}`}>Make PI</Link>
          : nowIdx === 5 ? <Link className={btnCls} href={`/invoices/new?enquiry=${id}`}>Make tax invoice</Link>
          : <Link className={btnCls} href={`/enquiries/${id}?open=order#pay-form`}>Record payment</Link>;
        const lq = quotes[quotes.length - 1];
        const ok = (v: unknown) => v !== null && v !== undefined && String(v).trim() !== "";
        const need = (v: unknown) => !ok(v);
        // the message the client sent: the enquiry mail if there is one, else what was pasted when it was saved
        const isEnqMail = (m: Row) => String(m.classification ?? "").toLowerCase() === "enquiry" || String(m.ai_verdict ?? "") === "enquiry";
        const TXN = ["po", "pi", "invoice", "invoice_issued", "payment", "payment_reminder", "quotation", "revised_quotation", "bill_request"];
        const txnMailIds = new Set(mails.filter((m) => TXN.includes(String(m.classification ?? "").toLowerCase())).map((m) => String(m.gmail_msg_id)));
        const flat = (u: unknown) => String(u ?? "").replace(/^file:/i, "").replace(/^\/+/, "").split(String.fromCharCode(92)).join("/").toLowerCase();
        const recordedPdf = new Set([...pos, ...pis, ...invs, ...quotes].map((x) => flat(x.pdf_url)).filter(Boolean));
        const srcMsg = mails.find((m) => m.direction === "in" && ok(m.body_text) && isEnqMail(m));
        const poMails = mails.filter((m) => m.direction === "in" && String(m.classification ?? "").toLowerCase() === "po");
        const message = (srcMsg ? String(srcMsg.body_text) : savedMessage ?? "").trim();
        const msgAtts = ((srcMsg?.atts as { id: number; name: string; path: string }[] | null) ?? []);
        const fileDocs = docs.filter((d) => !txnMailIds.has(String(d.gmail_msg_id ?? "")) && !recordedPdf.has(flat(d.url))).filter((d) => ["drawing", "enquiry"].includes(String(d.kind)) || (String(d.kind) === "other" && /\.(png|jpe?g|gif|webp|dwg|dxf)$/i.test(String(d.name ?? ""))));
        const files: { name: string; href: string; img: boolean }[] = [];
        const seen = new Set<string>();
        for (const d of fileDocs) { const h = docHref(String(d.url)); if (h && !seen.has(h)) { seen.add(h); files.push({ name: String(d.name ?? "file"), href: h, img: /\.(png|jpe?g|gif|webp)$/i.test(String(d.name ?? d.url)) }); } }
        for (const a of msgAtts) { const h = docHref(a.path); if (h && !seen.has(h) && !/^image\.(png|jpe?g)$/i.test(a.name)) { seen.add(h); files.push({ name: a.name, href: h, img: /\.(png|jpe?g|gif|webp)$/i.test(a.name) }); } }
        const notesText = [full.missing_details ? `Missing details: ${full.missing_details}` : "", full.details_asked ? `Asked from the client: ${full.details_asked}` : "", full.remarks ? String(full.remarks) : ""].filter(Boolean).join("\n");
        // order, invoice, payment rows: done / next / not available yet
        const done = [pos.length > 0, pis.length > 0, invs.length > 0, pays.length > 0];
        const nextRow = lostNow || !sentQ ? -1 : done.findIndex((d) => !d);
        const rowOn = (k: number) => !done[k] && !lostNow && (k === nextRow || done.slice(k + 1).some(Boolean));
        const rowLine = (k: number) => {
          const o = [
            pos.map((p) => `${p.po_no ?? "PO"} · ${fmtDate(String(p.po_date))}`),
            pis.map((p) => `${p.pi_no ?? "PI"}${Number(p.revision) > 0 ? " Rev " + p.revision : ""} · ${fmtDate(String(p.pi_date))}`),
            invs.map((p) => `${p.invoice_no ?? "Invoice"} · ${fmtDate(String(p.invoice_date))}`),
            pays.map((p) => `${money(Number(p.amount))} · ${fmtDate(String(p.paid_on))}`),
          ][k];
          return o;
        };
        const fileOf = (k: number) => {
          const arr = [pos, pis, invs, [] as Row[]][k] as Row[];
          return arr.map((p) => docHref(p.pdf_url as string)).find(Boolean) ?? null;
        };
        const SEE = "text-red-700 hover:underline";
        const NAv = <span className="text-stone-500">NA</span>;
        const lc = (m: Row) => String(m.classification ?? "").toLowerCase();
        const nearest = (list: Row[], date: unknown) => { const t = Date.parse(String(date ?? "")); return [...list].sort((a, b) => Math.abs(Date.parse(String(a.sent_at)) - t) - Math.abs(Date.parse(String(b.sent_at)) - t))[0]; };
        const seeMail = (m: Row | undefined) => (m ? <a className={SEE} href={`/mail/open?m=${encodeURIComponent(String(m.gmail_msg_id))}`} target="_blank" rel="noreferrer">see mail ↗</a> : NAv);
        const seeDoc = (url: unknown, href?: string) => { const h = href ?? docHref(url as string); return h ? <a className={SEE} href={h} target="_blank" rel="noreferrer">see doc ↗</a> : NAv; };
        const cameTo = (m: Row | undefined) => (m ? <span title="Which of our mailboxes it came to">{routeLabel(m.to_addr as string | null, m.cc_addr as string | null, m.mailbox as string | null, m.arrived_to as string | null)}</span> : NAv);
        const Fl = ({ rows }: { rows: [string, React.ReactNode][] }) => (
          <div className="grid grid-cols-[7.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1.5 text-[14px] text-stone-950">
            {rows.map(([k, v]) => <Fragment key={k}><span className="font-medium text-stone-700">{k}</span><span className="min-w-0 break-words">{v}</span></Fragment>)}
          </div>
        );
        const CardX = ({ title, children, id: cid }: { title: string; children: React.ReactNode; id?: string }) => (
          <section id={cid} className="rounded-xl border border-stone-300 bg-white p-4">
            <h2 className="mb-3 text-[12px] font-bold uppercase tracking-wider text-stone-600">{title}</h2>
            {children}
          </section>
        );
        const Fact = ({ label, v, children }: { label: string; v: unknown; children: React.ReactNode }) => (
          <div className={`rounded-lg p-1.5 ${need(v) ? "bg-red-50 ring-1 ring-red-300" : ""}`}>
            <div className="mb-1 text-[12px] font-medium text-stone-600">{label}</div>
            <div className="text-[14px] font-medium text-stone-950">{children}</div>
            {need(v) ? <div className="mt-0.5 text-[11px] font-bold text-red-700">Please fill</div> : null}
          </div>
        );
        const ORDER = [
          { label: "Purchase order", btn: "Upload PO", kind: "form" },
          { label: "Proforma invoice (PI)", btn: "Make PI", kind: "link", href: `/pi/new?enquiry=${id}` },
          { label: "Tax invoice (TI)", btn: "Make tax invoice", kind: "link", href: `/invoices/new?enquiry=${id}` },
          { label: "Payment", btn: "Record payment", kind: "form" },
        ];
        return (
          <div className="mx-auto max-w-4xl space-y-4">
            {/* header */}
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[13px] font-bold uppercase tracking-wider text-red-700">{kind}</div>
                <h1 className="text-[28px] font-semibold leading-tight tracking-tight text-stone-950">{title}</h1>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[16px] font-semibold text-stone-900">
                  <Link href={`/clients/${e.client_id}`} className="hover:text-red-700">{e.client_name}</Link>
                  {place ? <span className="text-[14px] font-normal text-stone-600">· {place}</span> : null}
                  <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${isClient ? "bg-emerald-100 text-emerald-900" : "bg-stone-200 text-stone-700"}`}>{isClient ? "Client" : "Prospect"}</span>
                  {lostNow ? <span className="rounded-full bg-stone-800 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-white">Lost</span> : null}
                </div>
                <div className="mt-0.5 text-[13px] text-stone-600">{fmtDate(e.enquiry_date)}{mgrName ? ` · ${mgrName}` : ""}</div>
                {(() => {
                  const again = (acts as Row[]).find((a) => String(a.action) === "Client asked again");
                  const asked = again ? String(again.at).slice(0, 10) : null;
                  if (!asked || !lq || String(lq.quote_date) >= asked) return null;
                  return (
                    <div className="mt-2 max-w-xl rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-950">
                      <b>The client asked again on {fmtDate(asked)}.</b> The latest quotation ({String(lq.quote_no)}) is dated {fmtDate(String(lq.quote_date))}, so it may have run out. Make a new version with today&apos;s date, then send it from the app:
                      <div className="mt-1.5"><Link className={btnGhost} href={`/enquiries/${id}/quote?revise=${lq.id}&today=1`}>Revise quotation with today&apos;s date</Link></div>
                    </div>
                  );
                })()}
                {txn ? <div className="mt-0.5 text-[13px] text-stone-700">Number <b className="text-stone-950">{txn.number}</b> · Quotation {txn.quotation ?? "NA"} · PI {txn.pi ?? "NA"}</div> : null}
              </div>
              <div className="flex items-center gap-2">
                <Link className={btnGhost} href={`/enquiries/${id}?edit=1#edit`}>Edit</Link>
                {nextBtn}
                <details className="relative">
                  <summary className="cursor-pointer list-none rounded-md border border-stone-300 bg-white px-3 py-1.5 text-base leading-none hover:border-red-400 [&::-webkit-details-marker]:hidden">⋯</summary>
                  <div className="absolute right-0 top-full z-30 mt-1 w-64 rounded-lg border border-stone-300 bg-white p-1.5 shadow-xl">
                    {lostNow ? (
                      <form action={reopen} className="p-1"><input type="hidden" name="id" value={id} /><button className="w-full rounded px-2 py-1.5 text-left text-[13px] hover:bg-stone-100">Re-open enquiry</button><p className="px-2 text-[11px] text-stone-500">Lost reason: {String(full.lost_reason ?? "not recorded")}</p></form>
                    ) : (
                      <details className="group">
                        <summary className="cursor-pointer list-none rounded px-2 py-1.5 text-[13px] hover:bg-stone-100 [&::-webkit-details-marker]:hidden">Mark as lost</summary>
                        <form action={markLost} className="space-y-1.5 p-2">
                          <input type="hidden" name="id" value={id} />
                          <input name="reason" placeholder="Why was it lost?" className={inputCls} />
                          <button className={btnGhost}>Mark as lost</button>
                        </form>
                      </details>
                    )}
                    <MergeEnquiry id={id} />
                    <ConfirmForm action={deleteEnquiry} confirmText="Delete this enquiry with its quotations, PO, PI, invoices and payments?">
                      <input type="hidden" name="id" value={id} /><input type="hidden" name="confirm" value="DELETE" />
                      <button className="w-full rounded px-2 py-1.5 text-left text-[13px] font-medium text-red-700 hover:bg-red-50">Delete enquiry</button>
                    </ConfirmForm>
                  </div>
                </details>
              </div>
            </div>

                  {editing && (
                    <form id="edit" action={updateEnquiryDetails} className="mb-4 space-y-3 rounded-xl border border-red-200 bg-red-50/40 p-4">
                      <input type="hidden" name="id" value={id} />
                      <div className="text-sm font-semibold">Edit enquiry <span className="font-normal text-stone-500">· change anything and press Save. Rolls are edited on their own blocks below.</span></div>
                      <div className="grid gap-3 md:grid-cols-3">
                        <label className="block text-xs font-medium text-stone-600">Company<input name="company" list="edit-clients" defaultValue={e.client_name} autoComplete="off" className={inputCls + " mt-1"} /></label>
                        <label className="block text-xs font-medium text-stone-600">Received on<input type="date" name="enquiry_date" defaultValue={String(e.enquiry_date).slice(0, 10)} className={inputCls + " mt-1"} /></label>
                        <label className="block text-xs font-medium text-stone-600">Source<input name="source" defaultValue={String(full.source ?? "")} className={inputCls + " mt-1"} /></label>
                        <label className="block text-xs font-medium text-stone-600">Client&rsquo;s own enquiry number<input name="client_ref" defaultValue={String(full.client_ref ?? "")} className={inputCls + " mt-1"} /></label>
                        <label className="block text-xs font-medium text-stone-600 md:col-span-2">Subject<input name="subject" defaultValue={String(full.subject ?? "")} className={inputCls + " mt-1"} /></label>
                        <label className="block text-xs font-medium text-stone-600">Type of work
                          <select name="enquiry_type" defaultValue={String(e.enquiry_type)} className={inputCls + " mt-1"}><option value="jobwork">Jobwork</option><option value="new_roll">New roll</option></select></label>
                        <label className="block text-xs font-medium text-stone-600">Kind of jobwork<input name="kind" defaultValue={String(e.jobwork_types ?? "")} placeholder="e.g. Recoating" className={inputCls + " mt-1"} /></label>
                      </div>
                      <div className="rounded-lg border border-stone-200 bg-white p-3">
                        <div className="text-xs font-bold uppercase tracking-wide text-stone-600">Contact person</div>
                        <div className="mt-1 grid gap-3 md:grid-cols-4">
                          <label className="block text-xs font-medium text-stone-600 md:col-span-4">Pick from this company&rsquo;s people
                            <select name="contact_id" defaultValue={String(full.contact_id ?? "")} className={inputCls + " mt-1"}>
                              <option value="">— keep as it is —</option>
                              {allContacts.map((c) => <option key={String(c.id)} value={String(c.id)}>{String(c.name ?? c.email)}{c.designation ? ` · ${c.designation}` : ""}{c.email ? ` · ${c.email}` : ""}</option>)}
                            </select></label>
                          <label className="block text-xs font-medium text-stone-600">Or add new: name<input name="contact_name" className={inputCls + " mt-1"} /></label>
                          <label className="block text-xs font-medium text-stone-600">Designation<input name="contact_designation" className={inputCls + " mt-1"} /></label>
                          <label className="block text-xs font-medium text-stone-600">Email<input name="contact_email" type="email" className={inputCls + " mt-1"} /></label>
                          <label className="block text-xs font-medium text-stone-600">Phone<input name="contact_phone" className={inputCls + " mt-1"} /></label>
                        </div>
                      </div>
                      <datalist id="edit-clients">{allClients.map((c) => <option key={String(c.name)} value={String(c.name)} />)}</datalist>
                      <div className="flex gap-2"><button className={btnCls}>Save changes</button><Link className={btnGhost} href={`/enquiries/${id}`}>Cancel</Link></div>
                    </form>
                  )}

            {/* where it is in the journey: the same strip as the company page, for this one enquiry */}
                  {e.overdue && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">Quotation is overdue — due {fmtDate(e.due_at)}.</div>}
            {journeyRow ? <Journey rows={[journeyRow]} back={`/enquiries/${id}`} /> : null}
            <details className="mb-3 rounded-xl border border-stone-300 bg-white p-3">
              <summary className="cursor-pointer text-[13px] font-semibold text-stone-800">Add a paper you already have: drawing, quotation, PO, PI, challan, tax invoice</summary>
              <div className="mt-3"><AddToOrder enquiryId={id} /></div>
            </details>

            <CardX title="Enquiry">
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Fact label="Type of work" v={e.enquiry_type}><EditCell id={id} field="enquiry_type" kind="select" value={String(e.enquiry_type ?? "")} width="w-full" options={[{ v: "jobwork", l: "Job work" }, { v: "new_roll", l: "New roller" }]} /></Fact>
                <Fact label="Date of enquiry" v={e.enquiry_date}><EditCell id={id} field="enquiry_date" kind="date" value={String(e.enquiry_date ?? "").slice(0, 10)} display={e.enquiry_date ? fmtDate(e.enquiry_date) : null} width="w-full" /></Fact>
                <Fact label="Sales manager" v={e.sales_manager_id}><EditCell id={id} field="sales_manager_id" kind="select" value={e.sales_manager_id !== null && e.sales_manager_id !== undefined ? String(e.sales_manager_id) : null} placeholder="Select" width="w-full" options={users.map((u) => ({ v: String(u.id), l: u.name }))} /></Fact>
                <Fact label="Second sales manager" v="optional"><EditCell id={id} field="second_manager_id" kind="select" value={e.second_manager_id !== null && e.second_manager_id !== undefined ? String(e.second_manager_id) : null} placeholder="None" width="w-full" options={users.filter((u) => u.id !== e.sales_manager_id).map((u) => ({ v: String(u.id), l: u.name }))} /></Fact>
                <Fact label="Lead source" v={full.source}><EditCell id={id} field="source" kind="select" value={full.source ? String(full.source) : null} placeholder="Select" width="w-full" options={[...new Set(["Email", "Verbal (told to sales manager)", "WhatsApp", "Phone call", "Visit / walk-in", "Reference", "Exhibition", "Website", "IndiaMART", "Other", "No enquiry received (quote sent)", ...(full.source ? [String(full.source)] : [])])].map((x) => ({ v: x, l: x }))} /></Fact>
              </div>
              <div className="my-4 border-t border-stone-200" />
              {srcMsg ? <><Fl rows={[["Came to", cameTo(srcMsg)], ["Mail", seeMail(srcMsg)], ["Files", files.length ? `${files.length} below` : NAv]]} /><div className="my-4 border-t border-stone-200" /></> : null}
              {message ? <pre className="max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-amber-200 bg-amber-50/60 p-3 font-sans text-[14.5px] leading-relaxed text-stone-950">{message}</pre>
                : <div className="text-[14px] text-stone-700">{full.no_enquiry_on_file ? "No enquiry message was received for this one: it was made from the order papers (PI, challan or quotation)." : "No message saved."}</div>}
              <div className="mt-3">
                <div className="mb-2 flex flex-wrap items-center gap-3"><AddFilesBox enquiryId={id} fixedKind="drawing" label="Upload drawing(s)" /><span className="text-[12.5px] text-stone-600">PDF, image or DWG. Pick one or many.</span></div>
                {files.length === 0 ? <div className="text-[13px] text-stone-600">No drawings or files attached.</div> : (
                  <div className="flex flex-wrap gap-3">
                    {files.map((f) => f.img
                      ? <a key={f.href} href={f.href} target="_blank" className="block"><img src={f.href} alt={f.name} className="h-28 rounded-lg border border-stone-300 object-cover" /><span className="block max-w-[10rem] truncate text-[12px] text-stone-800">{f.name}</span></a>
                      : <a key={f.href} href={f.href} target="_blank" className="rounded-lg border border-stone-300 bg-stone-50 px-3 py-2 text-[13px] font-medium text-stone-950 hover:border-red-400">📎 {f.name}</a>)}
                  </div>
                )}
              </div>
            </CardX>

            <CardX title="Rollers" id="rollers">
              {rollMsg ? <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[13.5px] text-amber-950">{rollMsg}</div> : null}
              {mailTable.length > 0 && mailTable.length !== R.length ? (
                <ConfirmForm action={rollsFromMailTable} confirmText={`Replace the ${R.length} roller line(s) here with the ${mailTable.length} rows of the table in the mail?`}>
                  <input type="hidden" name="enquiry_id" value={e.id} />
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[13.5px] text-amber-950">
                    <span>The mail has a table with <b>{mailTable.length} rollers</b>; {R.length} {R.length === 1 ? "line is" : "lines are"} saved here.</span>
                    <button className="rounded-md bg-red-600 px-3 py-1.5 text-[13px] font-semibold text-white hover:bg-red-700">Use the table from the mail</button>
                  </div>
                </ConfirmForm>
              ) : basicRead ? <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-2.5 text-[13.5px] text-amber-950">These lines were read without AI. Please check them against the message above.</div> : null}
              {R.length === 0 && mailTable.length === 0 && srcMsg ? (
                <form action={readRollsFromMail} className="mb-3"><input type="hidden" name="enquiry_id" value={e.id} /><button className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-[13px] font-semibold text-stone-900 hover:border-stone-600">Read rollers from the mail</button></form>
              ) : null}
              <RollTable key={JSON.stringify(tableRows)} enquiryId={id} rows={tableRows} rollers={rollOpts.own.concat(rollOpts.client)} newEnquiry={e.enquiry_type === "new_roll"} enquiryKind={String(e.jobwork_types ?? "")} action={saveRollTable} />
              <div className="mt-2 text-[12px] text-stone-600">Shaft, bearing, coating and other sizes of a roller are under “More” at the bottom of this page.</div>
            </CardX>

            <CardX title="Notes">
              <form action={saveNotes} className="grid gap-3 md:grid-cols-[minmax(0,1fr)_12rem]">
                <input type="hidden" name="id" value={id} />
                <label className="block text-[12px] font-medium text-stone-600">Missing details, what we asked the client, remarks
                  <textarea name="notes" defaultValue={notesText} rows={4} className={inputCls + " mt-1"} /></label>
                <label className="block text-[12px] font-medium text-stone-600">Next follow-up
                  <input type="date" name="next_followup" defaultValue={e.next_followup ?? ""} className={inputCls + " mt-1"} /></label>
                <div><button className={btnCls}>Save notes</button></div>
              </form>
            </CardX>

            {/* nothing is removed: the quotation, order, invoice and payment details are here, folded away (the journey above is the quick view) */}
            <details open={openMore} className="rounded-xl border border-stone-300 bg-white p-3">
              <summary className="cursor-pointer text-[13px] font-semibold text-stone-800">Quotation, order, invoice and payment details</summary>
              <div className="mt-3 space-y-4">
                <CostingStrip enquiryId={id} />
            {trail ? (
              <CardX title="Where this came from">
                <div className="space-y-1.5 text-[13.5px] text-black">
                  {trail.lines.map((l, i) => <div key={i} className="grid grid-cols-[9.5rem_minmax(0,1fr)] gap-x-3 border-t border-stone-200 pt-1.5 first:border-0 first:pt-0"><span className="font-semibold">{l.what}</span><span>{l.how}</span></div>)}
                </div>
              </CardX>
            ) : null}

            <CardX title="Quotation">
              {quotes.length === 0 ? (
                <div className="flex flex-wrap items-center justify-between gap-3"><span className="text-[14px] text-stone-700">No quotation yet.</span><span className="flex flex-wrap gap-2"><Link className={btnCls} href={`/enquiries/${id}/quote`}>Make quotation</Link><Link className={btnCls} href={`/quotes/upload?enquiry=${id}`}>Upload an existing quotation</Link></span></div>
              ) : (
                <div className="space-y-2">
                  {quotes.map((q) => (
                    <div key={String(q.id)} className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1">
                      <Fl rows={[
                        ["Quotation", <span key="q" className="flex flex-wrap items-baseline gap-x-2"><a className="font-semibold text-stone-950 underline decoration-stone-400 underline-offset-2 hover:text-red-700" href={`/quotes/${q.id}/pdf`} target="_blank" rel="noreferrer">{shortQuoteNo(String(q.quote_no))}</a><span className={`rounded px-1.5 text-[11px] font-semibold ${Number(q.revision) > 0 ? "bg-amber-100 text-amber-900" : "bg-stone-200 text-stone-900"}`}>{Number(q.revision) === 0 ? "Original" : `Rev ${q.revision}`}</span><span className="text-[12px] capitalize text-stone-600">{String(q.status).replace("_", " ")}</span></span>],
                        ["Date", fmtDate(String(q.quote_date))],
                        ["Made", <Link key="mf" className="underline decoration-stone-400 underline-offset-2 hover:text-red-700" title="Open to record or change it" href={`/quotes/${q.id}`}>{madeFromText(q.made_from as string | null) ?? "Not recorded"}</Link>],
                        ["Sent to client", q.sent_at ? fmtDate(String(q.sent_at)) : "not sent"],
                        ["Mail", q.sent_at ? seeMail(mails.find((m) => String(m.gmail_msg_id) === String(q.sent_message_id)) ?? nearest(mails.filter((m) => m.direction === "out" && ["quotation", "revised_quotation"].includes(lc(m))), q.sent_at)) : NAv],
                        ["Doc", seeDoc(null, `/quotes/${q.id}/pdf`)],
                        ["Working sheet", <QuoteSheet key="sh" id={Number(q.id)} url={(q.working_sheet_url as string | null) ?? null} note={(q.working_note as string | null) ?? null} />],
                      ]} />
                      <div className="flex items-center gap-4"><span className="text-[16px] font-bold tabular-nums text-stone-950">{money(Number(q.subtotal))} <span className="text-[11px] font-normal text-stone-600">ex GST</span></span><Link className="font-semibold text-red-700 hover:underline" href={`/quotes/${q.id}`}>Open</Link></div>
                    </div>
                  ))}
                  <div className="pt-1"><Link className={btnGhost} href={`/enquiries/${id}/quote?revise=${lq.id}`}>Make revision</Link></div>
                </div>
              )}
            </CardX>

            <CardX title="Order, invoice and payment" id="order">
              <div className="divide-y divide-stone-200">
                {ORDER.map((o, k) => {
                  const lines = rowLine(k), on = rowOn(k), isDone = done[k];
                  const f = fileOf(k);
                  return (
                    <div key={o.label} className={`py-3 first:pt-0 ${!isDone && !on ? "opacity-55" : ""}`}>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                        <span className="min-w-[10rem] text-[14px] font-semibold text-stone-950">{o.label}</span>
                        <span className="flex-1 text-[13.5px] text-stone-800">
                          {isDone ? <>{k === 0 || k === 3 ? "Received" : "Made"} · {lines.length}</> : on ? "Not recorded yet" : !sentQ ? "After the quotation is sent" : "After the step before"}
                        </span>
                        {!isDone ? (o.kind === "link"
                          ? (on ? <Link className={btnCls} href={o.href!}>{o.btn}</Link> : <button disabled className={btnGhost + " cursor-default"}>{o.btn}</button>)
                          : (on ? <a className={btnCls} href={k === 0 ? "#po-form" : "#pay-form"}>{o.btn}</a> : <button disabled className={btnGhost + " cursor-default"}>{o.btn}</button>)) : null}
                      </div>
                      {isDone ? (
                        <div className="mt-2 space-y-3 rounded-lg bg-stone-50 px-3 py-3">
                          {k === 0 && pos.map((p) => (
                            <Fl key={String(p.id)} rows={[
                              ["PO no", <span key="n" className="font-semibold">{String(p.po_no ?? "NA")}{p.so_no ? <span className="ml-1.5 rounded bg-stone-200 px-1.5 text-[11px] font-semibold">{String(p.so_no)}</span> : null}</span>],
                              ["Date", fmtDate(String(p.po_date))],
                              ["Came to", cameTo(nearest(mails.filter((m) => m.direction === "in" && lc(m) === "po"), p.po_date))],
                              ["Mail", seeMail(nearest(mails.filter((m) => m.direction === "in" && lc(m) === "po"), p.po_date))],
                              ["Doc", seeDoc(p.pdf_url)],
                            ]} />
                          ))}
                          {k === 0 && pos.filter((p) => docHref(p.pdf_url as string)).map((p) => {
                            const cands: PoCand[] = [...pis.map((x) => ({ key: `pi-${x.id}`, label: `PI ${x.pi_no ?? ""}${Number(x.revision) > 0 ? " · Rev " + x.revision : ""}` })), ...quotes.map((x) => ({ key: `quote-${x.id}`, label: `Quotation ${String(x.quote_no).split("/").pop()} · ${Number(x.revision) > 0 ? "Rev " + x.revision : "Original"}` }))];
                            const sug = [...cands].reverse().find((c) => c.key.startsWith("pi-"))?.key ?? cands[cands.length - 1]?.key;
                            return <div key={`chk${p.id}`}><PoCheckMenu poId={Number(p.id)} siblings={pos.filter((q) => docHref(q.pdf_url as string)).map((q) => Number(q.id))} options={[...cands.filter((c) => c.key === sug).map((c) => ({ ...c, suggested: true })), ...cands.filter((c) => c.key !== sug)]} /></div>;
                          })}
                          {k === 1 && pis.map((p) => (
                            <Fl key={String(p.id)} rows={[
                              ["PI no", <span key="n" className="font-semibold">{String(p.pi_no ?? "NA")}{Number(p.revision) > 0 ? ` · Rev ${p.revision}` : ""}</span>],
                              ["Date", fmtDate(String(p.pi_date))],
                              ["Amount", p.amount != null ? money(Number(p.amount)) : NAv],
                              ["Mail", seeMail(nearest(mails.filter((m) => lc(m) === "pi"), p.pi_date))],
                              ["Doc", seeDoc(p.pdf_url)],
                            ]} />
                          ))}
                          {k === 2 && invs.map((p) => (
                            <Fl key={String(p.id)} rows={[
                              ["Invoice no", <span key="n" className="font-semibold">{String(p.invoice_no ?? "NA")}</span>],
                              ["Date", fmtDate(String(p.invoice_date))],
                              ["Amount", p.amount != null ? money(Number(p.amount)) : NAv],
                              ["Mail", seeMail(nearest(mails.filter((m) => ["invoice", "invoice_issued"].includes(lc(m))), p.invoice_date))],
                              ["Doc", seeDoc(p.pdf_url)],
                            ]} />
                          ))}
                          {k === 3 && pays.map((p) => (
                            <Fl key={String(p.id)} rows={[
                              ["Amount", <span key="a" className="font-semibold">{money(Number(p.amount))}</span>],
                              ["Date", fmtDate(String(p.paid_on))],
                              ["Mode", [p.mode, p.reference].filter(Boolean).map(String).join(" · ") || NAv],
                              ["Receipt", seeDoc(docs.find((d) => String(d.kind) === "receipt" && String(d.name) === `Receipt ${p.reference}`)?.url)],
                            ]} />
                          ))}
                        </div>
                      ) : null}
                      {k === 0 && on ? (
                        <div id="po-form" className="mt-2"><a href={`/po/new?enquiry=${id}&back=/enquiries/${id}`} className={btnCls}>Upload the PO</a></div>
                      ) : null}
                      {k === 3 && on ? (
                        <details id="pay-form" className="mt-2 rounded-lg border border-dashed border-stone-300 p-3" open>
                          <summary className="cursor-pointer text-sm font-medium text-red-700">Record the payment</summary>
                          <form action={addPayment} className="mt-3 grid gap-3 md:grid-cols-4">
                            <input type="hidden" name="enquiry_id" value={id} />
                            <Field label="Received on"><input type="date" name="paid_on" className={inputCls} /></Field>
                            <Field label="Amount (Rs)"><input name="amount" type="number" step="any" className={inputCls} /></Field>
                            <Field label="Mode"><select name="mode" className={inputCls}><option>NEFT / RTGS</option><option>Cheque</option><option>UPI</option><option>Cash</option></select></Field>
                            <Field label="Reference"><input name="reference" className={inputCls} /></Field>
                            <div><button className={btnCls}>Save payment</button></div>
                          </form>
                        </details>
                      ) : null}
                    </div>
                  );
                })}
              </div>
              <p className="mt-2 text-[12px] text-stone-600">Something here came from mail sync and is wrong or missing? <a href="#more-order" className="font-semibold text-red-700 hover:underline">Open the full list to confirm or fix it</a>.</p>
            </CardX>

            {pos.length > 0 && clientQuotes.length > 0 && (
              <CardX title="Which quotation is each PO for?">
                <div className="space-y-2 text-[13.5px] text-stone-950">
                  {pos.map((p) => {
                    const val = Number(p.value) || 0;
                    const linked = clientQuotes.find((x) => x.id === Number(p.quote_id));
                    const byValue = val ? clientQuotes.find((x) => Math.abs(val - x.subtotal) <= Math.max(2, x.subtotal * 0.005) || Math.abs(val - x.subtotal * 1.18) <= Math.max(2, x.subtotal * 0.005)) : undefined;
                    const here = clientQuotes.find((x) => x.enquiry_id === id);
                    const sug = linked ?? byValue ?? here;
                    return (
                      <form key={String(p.id)} action={linkPO} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="po_id" value={String(p.id)} />
                        <span className="min-w-[10rem] font-semibold">PO {String(p.po_no ?? "—")}{val ? ` · ₹${Math.round(val).toLocaleString("en-IN")}` : ""}</span>
                        <select name="quote_id" defaultValue={sug ? String(sug.id) : ""} className="min-w-[18rem] rounded-md border border-stone-400 bg-white px-2 py-1 text-[13px]">
                          <option value="">Not linked to a quotation</option>
                          {clientQuotes.map((x) => <option key={x.id} value={x.id}>{shortQuoteNo(x.quote_no)}{x.revision > 0 ? ` R${x.revision}` : ""} · {fmtDate(x.quote_date)} · ₹{Math.round(x.subtotal).toLocaleString("en-IN")}{x.enquiry_id === id ? "" : " · other enquiry"}</option>)}
                        </select>
                        <span className="text-[12.5px]">{linked ? "linked" : byValue ? "suggested: same amount" : sug ? "suggested" : ""}</span>
                        <button className="rounded-md bg-stone-900 px-3 py-1 text-[13px] font-semibold text-white hover:bg-stone-700">{linked ? "Change" : "Link"}</button>
                      </form>
                    );
                  })}
                  <div className="text-[12.5px]">Linking a PO to a quotation also moves it to that quotation's enquiry.</div>
                </div>
              </CardX>
            )}
              </div>
            </details>

            {/* nothing is removed: the fuller views live here */}
            <details className="rounded-xl border border-stone-300 bg-white p-3">
              <summary className="cursor-pointer text-[13px] font-semibold text-stone-800">More: contact, full roller specification, orders and payments (edit), documents, emails, activity</summary>
              <div className="mt-3 space-y-4">
                <div id="more-rolls">
          <Card title="Rolls / specification">
            {drawingDocs.length > 0 && (
              <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
                <span className="font-bold uppercase tracking-wide text-stone-600">Drawings</span>
                {drawingDocs.map((d) => {
                  const href = docHref(String(d.url));
                  return href ? <a key={String(d.id)} href={href} target="_blank" className="rounded-md bg-stone-100 px-2 py-1 font-medium text-stone-900 hover:bg-red-50">📎 {String(d.name)}</a> : null;
                })}
              </div>
            )}
            {rolls.length > 0 && <div className="px-3 pb-1 text-[11.5px] text-stone-800">Click a row to open it and edit.</div>}
            {rolls.length > 0 && (
              <div className={`${ROLLGRID} px-3 pb-1 text-[10px] font-semibold uppercase tracking-wide text-stone-900`}>
                <span>Drawing no.</span><span>Roller</span><span>Qty</span><span>Size</span><span>Coating</span><span>Details</span><span>Still to get</span>
              </div>
            )}
            <div className="space-y-1.5">
              {rolls.map((r) => {
                const status = (r.field_status as Record<string, string> | null) ?? {};
                const missing = FIELDS.filter((f) => status[f.key] === "missing").map((f) => f.label.replace(/ \(mm\)/, ""));
                const own = rollOpts.own.some((x) => x.toLowerCase() === String(r.roll_type ?? "").toLowerCase());
                const dn = norm(r.drawing_no);
                const dd = dn ? drawingDocs.find((d) => norm(d.name).includes(dn)) : null;
                const href = dd ? docHref(String(dd.url)) : null;
                return (
                  <details key={String(r.id)} className="group rounded-lg border border-stone-200 bg-white">
                    <summary className={`${ROLLGRID} cursor-pointer list-none items-start px-3 py-2 text-[13px] [&::-webkit-details-marker]:hidden`}>
                      <span className="text-stone-950">{href ? <a className="font-semibold text-red-700 hover:underline" href={href} target="_blank">📎 {String(r.drawing_no)}</a> : r.drawing_no ? <span className="font-semibold">{String(r.drawing_no)}</span> : <span className="text-stone-700">—</span>}</span>
                      <span><span className={`rounded px-1.5 py-0.5 text-[12px] font-semibold ${r.roll_type ? (own ? "bg-emerald-100 text-emerald-900" : "bg-violet-100 text-violet-900") : "bg-stone-100 text-stone-800"}`}>{String(r.roll_type ?? "Roller not set")}</span></span>
                      <span className="font-semibold tabular-nums text-stone-950">× {String(r.qty)}</span>
                      <span className="tabular-nums text-stone-950">{r.dia ? `Ø ${String(r.dia)}` : "Ø —"}{r.fl ? ` × ${String(r.fl)} mm` : ""}{r.oal ? <span className="block text-[11.5px] text-stone-800">overall {String(r.oal)} mm</span> : null}</span>
                      <span className="text-stone-950">{r.coating ? <span className="block">Client: {String(r.coating)}</span> : null}{r.our_coating ? <span className="block text-emerald-800">Ours: {String(r.our_coating)}</span> : null}{!r.coating && !r.our_coating ? <span className="text-stone-700">—</span> : null}</span>
                      <span className="text-[12px] leading-snug text-stone-900">{details(r) || <span className="text-stone-700">—</span>}</span>
                      <span>{missing.length > 0 ? <span title={missing.join(", ")} className="inline-block rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-950">Ask client: {missing.slice(0, 3).join(", ")}{missing.length > 3 ? ` +${missing.length - 3}` : ""}</span> : <span className="text-[12px] text-emerald-800">Complete</span>}</span>
                    </summary>
                    <div className="border-t border-stone-100 p-3">
                      <RollForm enquiryId={id} work={String(e.enquiry_type)} kind={String(e.jobwork_types ?? "")} options={rollOpts} initial={r as never} action={saveRoll} submitLabel="Save changes" />
                    </div>
                  </details>
                );
              })}
              {rolls.length === 0 && (
                <div className="rounded-lg border border-dashed border-stone-300 p-3 text-sm text-stone-500">
                  No rolls recorded yet.
                  <form action={readRollsFromMail} className="ml-2 inline"><input type="hidden" name="enquiry_id" value={e.id} /><button className="rounded-md border border-stone-300 bg-white px-2 py-0.5 text-xs font-semibold text-stone-900 hover:bg-stone-50">Read rolls from the mail</button></form>
                </div>
              )}
            </div>
            <Add title="+ Add roll">
              <RollForm enquiryId={id} work={String(e.enquiry_type)} kind={String(e.jobwork_types ?? "")} options={rollOpts} action={saveRoll} submitLabel="Add roll" />
            </Add>
          </Card>
                </div>
          <Card title="Client & contact">
            <div className="text-sm">
              <Link href={`/clients/${e.client_id}`} className="font-medium text-red-700 hover:underline">{e.client_name}</Link>
              <div className="text-stone-500">{enqAddr ? addrLabel(enqAddr) : [client[0]?.city, client[0]?.state].filter(Boolean).join(", ")} {client[0]?.industry ? "· " + client[0].industry : ""}</div>
              {contact[0] && (
                <div className="mt-2 border-t border-stone-100 pt-2">
                  <div>{String(contact[0].name ?? "")} <span className="text-stone-500">{String(contact[0].designation ?? "")}</span></div>
                  <div className="text-stone-500">{String(contact[0].email ?? "")} {String(contact[0].phone ?? "")}</div>
                </div>
              )}
              {linked.map((p) => (
                <div key={String(p.id)} className="mt-2 border-t border-stone-100 pt-2">
                  <div>{String(p.name ?? p.email ?? "")} <span className="text-stone-500">{String(p.designation ?? "")}</span>{p.role === "challan" ? <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-900">on the challan</span> : null}</div>
                  <div className="text-stone-500">{String(p.name ? p.email ?? "" : "")} {String(p.phone ?? "")}</div>
                </div>
              ))}
              <AddContact clientId={e.client_id} enquiryId={id} back={`/enquiries/${id}`} />
              {typeof full.email_link === "string" && full.email_link && <a className="mt-2 block text-red-700 hover:underline" href={full.email_link} target="_blank">Open enquiry email</a>}
            </div>
          </Card>
                <div id="more-order">
          <Card title="Order → PI → Invoice → Payment">
            <div className="space-y-4 text-sm">
              <div>
                <div className="mb-1 font-medium">Purchase orders</div>
                {pos.map((p) => <div key={String(p.id)} className="flex justify-between border-t border-stone-100 py-1"><span>{String(p.po_no ?? "—")}{p.so_no ? <span className="ml-1.5 rounded bg-stone-100 px-1.5 py-0.5 text-[11px] font-semibold text-stone-700">{String(p.so_no)}</span> : null} · {fmtDate(p.po_date as string)}{p.received_via ? <span className="ml-1.5 text-[11px] text-stone-500">via {String(p.received_via)}</span> : null}{docHref(p.pdf_url as string) && <a className="ml-2 text-xs text-red-700 hover:underline" href={docHref(p.pdf_url as string)!} target="_blank">open file</a>}</span><b>{money(p.value as number)}</b></div>)}
                <Add title="+ Record PO">
                  <form action={addPO} className="grid gap-3 md:grid-cols-3">
                    <input type="hidden" name="enquiry_id" value={id} />
                    {lastQuote && <input type="hidden" name="quote_id" value={String(lastQuote.id)} />}
                    <Field label="PO / Job order no."><input name="po_no" className={inputCls} /></Field>
                    <Field label="PO date"><input type="date" name="po_date" className={inputCls} /></Field>
                    <Field label="PO value (Rs)"><input name="value" type="number" step="any" className={inputCls} /></Field>
                    <Field label="Order type"><select name="order_type" className={inputCls}><option>Job work</option><option>New roll</option><option>Repair</option></select></Field>
                    <Field label="RGP / customer DC no."><input name="rgp_dc_no" className={inputCls} /></Field>
                    <Field label="PO PDF link"><input name="pdf_url" className={inputCls} /></Field>
                    <Field label="Received by"><select name="received_via" className={inputCls}><option value="email">Email</option><option value="whatsapp">WhatsApp</option><option value="post">Post / hand</option></select></Field>
                    <Field label="Delivery terms"><input name="delivery_terms" className={inputCls} /></Field>
                    <Field label="Payment terms"><input name="payment_terms" className={inputCls} /></Field>
                    <Field label="Notes"><input name="notes" className={inputCls} /></Field>
                    <div><button className={btnCls}>Save PO (makes a sales order)</button></div>
                  </form>
                </Add>
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between font-medium"><span>Proforma invoices</span><Link href={`/pi/new?enquiry=${id}`} className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700">+ Create PI</Link></div>
                {pis.map((p) => <div key={String(p.id)} className="flex justify-between border-t border-stone-100 py-1"><span>{Number(p.nlines) > 0 ? <Link href={`/pi/${p.id}`} className="font-medium text-red-700 hover:underline">{String(p.pi_no ?? "—")}</Link> : String(p.pi_no ?? "—")} · {fmtDate(p.pi_date as string)}{Number(p.revision) > 0 ? <span className="ml-1.5 rounded bg-sky-100 px-1 text-[10px] font-bold text-sky-900">REV {String(p.revision)}</span> : null}{Number(p.revision) > 0 ? <Link href={`/pi/${p.id}/changes`} className="ml-1.5 text-xs text-red-700 hover:underline">what changed</Link> : null}{p.sent_via ? <span className="ml-1.5 text-[11px] text-emerald-700">sent via {String(p.sent_via)}</span> : null}{docHref(p.pdf_url as string) && <a className="ml-2 text-xs text-red-700 hover:underline" href={docHref(p.pdf_url as string)!} target="_blank">open file</a>}</span><span>Advance {money(p.advance_received as number)} / <b>{money(p.amount as number)}</b></span></div>)}
                <Add title="+ Record PI">
                  <form action={addPI} className="grid gap-3 md:grid-cols-3">
                    <input type="hidden" name="enquiry_id" value={id} />
                    <Field label="PI no."><input name="pi_no" className={inputCls} /></Field>
                    <Field label="PI date"><input type="date" name="pi_date" className={inputCls} /></Field>
                    <Field label="Amount (Rs)"><input name="amount" type="number" step="any" className={inputCls} /></Field>
                    <Field label="Advance received (Rs)"><input name="advance_received" type="number" step="any" className={inputCls} /></Field>
                    <Field label="PI PDF link"><input name="pdf_url" className={inputCls} /></Field>
                    <div className="flex items-end"><button className={btnCls}>Save PI</button></div>
                  </form>
                </Add>
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between font-medium"><span>Tax invoices</span><Link href={`/invoices/new?enquiry=${id}`} className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-semibold text-white hover:bg-red-700">+ Create tax invoice</Link></div>
                {invs.map((p) => <div key={String(p.id)} className="flex justify-between border-t border-stone-100 py-1"><span>{Number(p.nlines) > 0 ? <Link href={`/invoices/${p.id}`} className="font-medium text-red-700 hover:underline">{String(p.invoice_no ?? "—")}</Link> : String(p.invoice_no ?? "—")} · {fmtDate(p.invoice_date as string)}{p.in_tally ? <span className="ml-1.5 text-[11px] text-emerald-700">in Tally</span> : null}{docHref(p.pdf_url as string) && <a className="ml-2 text-xs text-red-700 hover:underline" href={docHref(p.pdf_url as string)!} target="_blank">open file</a>}</span><b>{money(p.amount as number)}</b></div>)}
                <Add title="+ Record tax invoice">
                  <form action={addInvoice} className="grid gap-3 md:grid-cols-3">
                    <input type="hidden" name="enquiry_id" value={id} />
                    <Field label="Invoice no."><input name="invoice_no" className={inputCls} /></Field>
                    <Field label="Invoice date"><input type="date" name="invoice_date" className={inputCls} /></Field>
                    <Field label="Amount (Rs)"><input name="amount" type="number" step="any" className={inputCls} /></Field>
                    <Field label="Invoice PDF link"><input name="pdf_url" className={inputCls} /></Field>
                    <div className="flex items-end"><button className={btnCls}>Save invoice</button></div>
                  </form>
                </Add>
              </div>
              <div>
                <div className="mb-1 font-medium">Payments</div>
                {pays.map((p) => <div key={String(p.id)} className="flex justify-between border-t border-stone-100 py-1"><span>{fmtDate(p.paid_on as string)} · {String(p.mode ?? "")} {String(p.reference ?? "")}</span><b>{money(p.amount as number)}</b></div>)}
                <Add title="+ Record payment">
                  <form action={addPayment} className="grid gap-3 md:grid-cols-4">
                    <input type="hidden" name="enquiry_id" value={id} />
                    <Field label="Received on"><input type="date" name="paid_on" className={inputCls} /></Field>
                    <Field label="Amount (Rs)"><input name="amount" type="number" step="any" className={inputCls} /></Field>
                    <Field label="Mode"><select name="mode" className={inputCls}><option>NEFT / RTGS</option><option>Cheque</option><option>UPI</option><option>Cash</option></select></Field>
                    <Field label="Reference"><input name="reference" className={inputCls} /></Field>
                    <div><button className={btnCls}>Save payment</button></div>
                  </form>
                </Add>
              </div>
            </div>
          </Card>
                </div>
          <div id="docs"><Card title="Documents & links">
            <div className="space-y-3 text-sm">
              {DOC_ORDER.filter((k) => docs.some((d) => String(d.kind) === k || (k === "other" && !DOC_ORDER.includes(String(d.kind))))).map((k) => (
                <div key={k}>
                  <div className="mb-0.5 text-[11px] font-bold uppercase tracking-wide text-stone-500">{DOC_LABEL[k]}</div>
                  {docs.filter((d) => String(d.kind) === k || (k === "other" && !DOC_ORDER.includes(String(d.kind)))).map((d) => {
                    const href = docHref(String(d.url));
                    return href
                      ? <a key={String(d.id)} href={href} target="_blank" className="block truncate text-red-700 hover:underline">{String(d.name ?? d.url)}</a>
                      : <span key={String(d.id)} className="block truncate text-stone-500">{String(d.name ?? d.url)}</span>;
                  })}
                </div>
              ))}
              {docs.length === 0 && <div className="text-stone-400">No documents linked.</div>}
            </div>
            <AddFilesBox enquiryId={id} />
            <Add title="+ Link a Drive file">
              <form action={addDocument} className="space-y-2">
                <input type="hidden" name="enquiry_id" value={id} />
                <select name="kind" className={inputCls}><option value="drawing">Drawing</option><option value="enquiry">Enquiry</option><option value="quote">Quotation</option><option value="po">PO</option><option value="pi">PI</option><option value="invoice">Invoice</option><option value="other">Other</option></select>
                <input name="name" placeholder="Name" className={inputCls} />
                <input name="url" placeholder="Drive / Gmail link" className={inputCls} required />
                <button className={btnCls}>Add</button>
              </form>
            </Add>
          </Card></div>
      {srcMail && (
        <details className="mb-4 rounded-xl border border-stone-300 bg-white p-3">
          <summary className="cursor-pointer text-sm font-semibold text-stone-900">Briefing and company research <span className="font-normal text-stone-500">· from the enquiry mail</span></summary>
          <div className="mt-3 grid gap-3 lg:grid-cols-2"><MailBrief mid={srcMail} /><CompanyResearch mid={srcMail} /></div>
        </details>
      )}
          <Card title={`Emails (${mails.length})`}>
            <ol className="space-y-2.5 text-xs">
              {mails.map((m) => {
                const atts = (m.atts as { id: number; name: string; path: string }[] | null) ?? [];
                return (
                  <li key={String(m.gmail_msg_id)} className="border-l-2 border-stone-200 pl-2">
                    <details className="group">
                      <summary className="cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                        <div className="font-medium text-stone-800"><span className="mr-1 text-stone-400 group-open:rotate-90 inline-block">▸</span>{String(m.subject ?? "(no subject)")}</div>
                        <div className="text-stone-500">
                          {fmtDate(String(m.sent_at))} · {m.direction === "out" ? "sent" : m.direction === "internal" ? "internal" : "received"} · {String(m.classification ?? "").replace("_", " ")}
                        </div>
                      </summary>
                      <div className="mt-1.5">
                        <div className="mb-1 text-stone-500">from {String(m.from_addr ?? "")}</div>
                        {m.body_html ? (
                          <iframe title="mail" sandbox="" className="h-72 w-full resize-y rounded-lg border border-stone-200 bg-white"
                            srcDoc={`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><base target="_blank"><style>body{font:13px Arial,sans-serif;color:#1c1917;margin:10px}table{border-collapse:collapse}td,th{border:1px solid #d6d3d1;padding:3px 6px}</style>${String(m.body_html)}`} />
                        ) : (
                          <pre className="max-h-64 overflow-auto whitespace-pre-wrap font-sans text-[12.5px] text-stone-700">{String(m.body_text ?? "").slice(0, 4000).trim() || "(no text)"}</pre>
                        )}
                      </div>
                    </details>
                    {atts.map((a) => {
                      const href = docHref(a.path);
                      return href
                        ? <a key={a.id} href={href} target="_blank" className="mr-2 inline-block text-red-700 hover:underline">📎 {a.name}</a>
                        : <span key={a.id} className="mr-2 inline-block text-stone-400">📎 {a.name}</span>;
                    })}
                  </li>
                );
              })}
              {mails.length === 0 && <li className="text-stone-400">No emails linked yet.</li>}
            </ol>
          </Card>
          <Card title="Activity">
            <ol className="space-y-2 text-xs">
              {acts.map((a, i) => (
                <li key={i} className="border-l-2 border-stone-200 pl-2">
                  <div className="font-medium">{String(a.action)} {a.detail ? <span className="font-normal text-stone-500">· {String(a.detail)}</span> : null}</div>
                  <div className="text-stone-400">{fmtDate(String(a.at))} {a.who ? "· " + String(a.who) : ""}</div>
                </li>
              ))}
            </ol>
          </Card>
              </div>
            </details>
          </div>
        );
      })()}
    </>
  );
}
