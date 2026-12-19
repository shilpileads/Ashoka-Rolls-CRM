import Link from "@/components/NoPrefetchLink";
import { notFound } from "next/navigation";
import { one, query, run } from "@/lib/db";
import { revalidatePath } from "next/cache";
import { PageHead, fmtDate } from "@/components/ui";
import LinkedDocs from "@/components/LinkedDocs";
import { linkedFor } from "@/lib/linked";
import { docHref } from "@/lib/files";
import AddFilesBox from "@/components/AddFilesBox";
import AddToOrder from "@/components/AddToOrder";

export const dynamic = "force-dynamic";
const a = "font-semibold text-red-700 underline-offset-2 hover:underline";
const th = "border-b border-stone-300 bg-stone-50 px-3 py-2 text-left text-[11.5px] font-bold uppercase tracking-wide text-stone-600";
const inr = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `₹${Math.round(v).toLocaleString("en-IN")}`);
const n2 = (v: number | null | undefined) => (v === null || v === undefined ? "" : v.toLocaleString("en-IN", { maximumFractionDigits: 2 }));
const day = (v: string | null | undefined) => (v ? fmtDate(v) : null);
const noPrefix = (n: string | null) => (n ?? "").replace(/^ARLLP\/[^/]+\/\d{4}-\d{2}\//, "");
const btn = "rounded-md border border-stone-300 bg-white px-3 py-1.5 text-sm font-semibold hover:border-red-400";

function Card({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-stone-300 bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-center justify-between gap-2"><h2 className="text-[12px] font-bold uppercase tracking-wide text-stone-700">{title}</h2>{action}</div>
      <div className="text-[13.5px] text-stone-900">{children}</div>
    </section>
  );
}
const Empty = ({ children }: { children: React.ReactNode }) => <div className="text-stone-500">{children}</div>;

/** Marks the order as running or gone out. */
async function setOrderStatus(f: FormData) {
  "use server";
  const id = parseInt(String(f.get("id")), 10), v = f.get("status") === "dispatched" ? "dispatched" : "active";
  if (!id) return;
  await run("UPDATE purchase_orders SET order_status=$2 WHERE id=$1", [id, v]);
  revalidatePath(`/po/${id}`); revalidatePath("/desk/po");
}

/** One purchase order and everything that belongs to its order: enquiry and drawings, costing, quotation, PI, challan, invoice, payments and mails. */
export default async function PoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const po = await one<Record<string, any>>(
    `SELECT po.*, po.po_date::text AS d, po.delivery_date::text AS dd, po.received_on::text AS ro, po.challan_in_date::text AS cd,
            c.name AS client, c.id AS cid, c.gst_no AS cgst, c.address AS caddr, c.city AS ccity, c.state AS cstate,
            e.id AS eid, e.subject AS esubject, e.enquiry_type AS etype, e.enquiry_date::text AS edate, e.source AS esource, e.stage AS estage, e.next_followup::text AS followup,
            (SELECT name FROM app_users u WHERE u.id=e.sales_manager_id) AS manager, q.quote_no AS qno, q.revision AS qrev
     FROM purchase_orders po JOIN enquiries e ON e.id=po.enquiry_id JOIN clients c ON c.id=e.client_id LEFT JOIN quotes q ON q.id=po.quote_id WHERE po.id=$1`, [parseInt(id, 10)]).catch(() => undefined);
  if (!po) notFound();
  const eid: number = po.eid;
  const [lines, rolls, docs, quotes, pis, cards, invoices, pays, mails, costs, otherPos] = await Promise.all([
    query<{ description: string | null; roller: string | null; work: string | null; dia: number | null; fl: number | null; qty: number | null; rate: number | null }>("SELECT description, roller, work, dia::float8 AS dia, fl::float8 AS fl, qty::float8 AS qty, rate::float8 AS rate FROM po_lines WHERE po_id=$1 ORDER BY line_no, id", [po.id]),
    query<{ roll_type: string | null; qty: number | null; dia: number | null; fl: number | null; coating: string | null; other_spec: string | null }>("SELECT roll_type, qty::float8 AS qty, dia::float8 AS dia, fl::float8 AS fl, COALESCE(NULLIF(our_coating,''), coating) AS coating, other_spec FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no, id", [eid]),
    query<{ id: number; kind: string; name: string | null; url: string; at: string }>("SELECT id, kind, name, url, created_at::text AS at FROM documents WHERE enquiry_id=$1 ORDER BY created_at DESC, id DESC LIMIT 40", [eid]),
    query<{ id: number; quote_no: string; revision: number; d: string; subtotal: number | null; status: string | null }>("SELECT id, quote_no, revision, quote_date::text AS d, subtotal::float8 AS subtotal, status FROM quotes WHERE enquiry_id=$1 AND NOT is_test ORDER BY revision DESC, id DESC", [eid]),
    query<{ id: number; pi_no: string | null; revision: number; d: string | null; amount: number | null; sent: boolean }>("SELECT id, pi_no, revision, pi_date::text AS d, amount::float8 AS amount, (sent_on IS NOT NULL OR sent_at IS NOT NULL) AS sent FROM proforma_invoices WHERE enquiry_id=$1 ORDER BY pi_date DESC NULLS LAST, revision DESC, id DESC", [eid]),
    query<{ id: number; client_id: number; challan_in_no: string | null; job_no: string | null; d: string | null; file_url: string | null; po_id: number | null }>("SELECT id, client_id, challan_in_no, job_no, challan_in_date::text AS d, file_url, po_id FROM jobcards WHERE enquiry_id=$1 ORDER BY challan_in_date DESC NULLS LAST, id DESC", [eid]),
    query<{ invoice_no: string | null; d: string | null; amount: number | null }>("SELECT invoice_no, invoice_date::text AS d, amount::float8 AS amount FROM invoices WHERE enquiry_id=$1 ORDER BY invoice_date DESC NULLS LAST, id DESC", [eid]),
    query<{ on: string | null; amount: number; mode: string | null; reference: string | null }>('SELECT paid_on::text AS "on", amount::float8 AS amount, mode, reference FROM payments WHERE enquiry_id=$1 ORDER BY paid_on DESC NULLS LAST, id DESC', [eid]),
    query<{ at: string | null; direction: string | null; subject: string | null; cls: string | null }>("SELECT sent_at::text AS at, direction, subject, classification AS cls FROM emails WHERE enquiry_id=$1 ORDER BY sent_at DESC NULLS LAST LIMIT 8", [eid]).catch(() => []),
    query<{ status: string | null; total: number | null }>("SELECT status, COALESCE(NULLIF(inputs->>'finalPrice','')::float8, total) AS total FROM enquiry_costings WHERE enquiry_id=$1 ORDER BY id", [eid]).catch(() => []),
    query<{ id: number; po_no: string | null; d: string | null; value: number | null }>("SELECT id, po_no, po_date::text AS d, value::float8 AS value FROM purchase_orders WHERE enquiry_id=$1 AND id<>$2 ORDER BY po_date DESC NULLS LAST, id DESC", [eid, po.id]),
  ]);
  const linked = (await linkedFor([eid])).get(eid);
  const file = docHref(po.pdf_url);
  const edit = `/po/new?enquiry=${eid}&edit=${po.id}&back=${encodeURIComponent(`/po/${po.id}`)}`;
  const company = po.bill_name || po.client;
  const sum = lines.reduce((t, l) => t + (l.qty ?? 0) * (l.rate ?? 0), 0);
  const worksFor = (v: string | null) => v || "";
  // rows that only carry our own company's name came from a misread paper: not rollers, so not shown
  const shownRolls = rolls.filter((r) => r.dia || !/^ashoka rolls/i.test(r.roll_type ?? ""));
  const more = ([["Received on", day(po.ro)], ["Received by", po.received_via], ["Delivery date", day(po.dd)], ["Payment terms", po.payment_terms], ["Contact", po.contact], ["Job card no.", po.job_card_no], ["Challan in", [po.challan_in_no, day(po.cd)].filter(Boolean).join(" · ")],
    ["Our unit", po.unit], ["Bill to", po.bill_address], ["Deliver to", po.delivery_address], ["Notes", po.notes]] as [string, string | null | undefined][]).filter(([, v]) => v);
  const paidTotal = pays.reduce((t, x) => t + x.amount, 0), invTotal = invoices.reduce((t, x) => t + (x.amount ?? 0), 0);
  const drawings = docs.filter((d) => d.kind === "drawing"), otherDocs = docs.filter((d) => d.kind !== "drawing" && d.url !== po.pdf_url);

  return (
    <>
      <div className="mb-1 text-[12px]"><Link href={`/desk/po`} className="text-stone-600 hover:text-red-700">← Purchase orders</Link></div>
      <PageHead title={`Purchase order ${po.po_no ?? "(no number)"}`} sub={`${po.client}${po.d ? ` · ${fmtDate(po.d)}` : ""}${po.value ? ` · ${inr(po.value)}` : ""}`}
        right={<div className="flex flex-wrap gap-2">
          <form action={setOrderStatus} className="flex items-center gap-2">
            <input type="hidden" name="id" value={po.id} /><input type="hidden" name="status" value={po.order_status === "active" ? "dispatched" : "active"} />
            {po.order_status ? <span className={`rounded px-2 py-1 text-[12px] font-bold ${po.order_status === "active" ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-900"}`}>{po.order_status === "active" ? "Active order" : "Dispatched"}</span> : null}
            <button type="submit" className={btn}>{po.order_status === "active" ? "Mark dispatched" : "Mark active"}</button>
          </form>
          <Link href={edit} className={btn}>Edit PO</Link>
          {file ? <a href={file} target="_blank" className={btn}>Open PO file</a> : null}
          <Link href={`/pi/new?enquiry=${eid}`} className="rounded-md bg-red-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-red-700">+ Make a PI</Link>
        </div>} />
      <LinkedDocs l={linked} className="mb-3" />

      <div className="mb-3 overflow-hidden rounded-xl border-2 border-stone-300 bg-white text-[13.5px] text-stone-900">
        <div className="border-b border-stone-300 bg-stone-100 px-4 py-2 text-center text-[13px] font-bold uppercase tracking-widest text-stone-800">Purchase order</div>
        <div className="grid border-b border-stone-300 md:grid-cols-2">
          <div className="px-4 py-3 md:border-r md:border-stone-300">
            <div className="text-[17px] font-bold">{company}</div>
            {po.bill_address || po.caddr ? <div className="mt-0.5">{po.bill_address || po.caddr}</div> : null}
            {po.gst_no || po.cgst ? <div className="mt-0.5">GST {po.gst_no || po.cgst}</div> : null}
          </div>
          <div className="border-t border-stone-300 md:border-t-0">
            {[["PO number", po.po_no ?? "no number"], ["PO date", day(po.d)], ["Order value", inr(po.value)], ["Quotation", po.qno ? `${noPrefix(po.qno)}${po.qrev > 0 ? ` Rev ${po.qrev}` : ""}` : "Not linked"]].map(([l, v]) => (
              <div key={l} className="flex items-baseline justify-between gap-4 border-t border-stone-200 px-4 py-2 first:border-t-0"><span className="text-stone-700">{l}</span><span className="text-right font-semibold tabular-nums text-stone-950">{v || "—"}</span></div>
            ))}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse">
            <thead><tr><th className={`${th} w-12 pl-4`}>Sr</th><th className={th}>Roller</th><th className={th}>Type of work</th><th className={th}>Size (mm)</th><th className={`${th} text-right`}>Qty</th><th className={`${th} text-right`}>Rate</th><th className={`${th} pr-4 text-right`}>Amount</th></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i} className="border-b border-stone-200 align-top">
                  <td className="py-2.5 pl-4 pr-3 text-stone-600">{i + 1}</td>
                  <td className="whitespace-pre-line px-3 py-2.5 font-semibold">{l.roller || l.description}{l.roller && l.description && l.description !== l.roller ? <div className="font-normal text-stone-700">{l.description}</div> : null}</td>
                  <td className="px-3 py-2.5">{worksFor(l.work)}</td>
                  <td className="px-3 py-2.5 tabular-nums">{l.dia && l.fl ? `${l.dia} × ${l.fl}` : ""}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{n2(l.qty)}</td><td className="px-3 py-2.5 text-right tabular-nums">{n2(l.rate)}</td>
                  <td className="py-2.5 pl-3 pr-4 text-right font-semibold tabular-nums">{l.qty != null && l.rate != null ? n2(l.qty * l.rate) : ""}</td>
                </tr>))}
              {!lines.length ? <tr><td colSpan={7} className="px-4 py-3 text-stone-600">The rollers were not recorded on this PO. Open the PO file to see them.</td></tr> : null}
            </tbody>
          </table>
        </div>
        {lines.length && sum ? <div className="flex justify-end gap-6 border-t border-stone-300 bg-stone-50 px-4 py-2 font-semibold"><span className="text-stone-700">Total of the lines (before tax)</span><span className="tabular-nums">{inr(sum)}</span></div> : null}
      </div>
      {more.length ? (
        <dl className="mb-4 grid gap-x-8 rounded-xl border border-stone-300 bg-white px-4 py-2 md:grid-cols-3">
          {more.map(([l, v]) => <div key={l} className="py-2"><dt className="text-[11px] font-bold uppercase tracking-wide text-stone-600">{l}</dt><dd className="whitespace-pre-line text-[14px] font-medium text-stone-900">{v}</dd></div>)}
        </dl>
      ) : null}

      <h2 className="mb-2 mt-5 text-[13px] font-bold uppercase tracking-wide text-stone-800">Everything on this order</h2>
      <div className="grid gap-3 md:grid-cols-2">
        <Card title="Enquiry" action={<Link href={`/enquiries/${eid}`} className={a}>Open enquiry</Link>}>
          <div className="font-semibold">{po.esubject || "Enquiry"}</div>
          <div className="text-stone-700">{po.etype === "new_roll" ? "New roll" : "Job work"}{po.edate ? ` · ${fmtDate(po.edate)}` : ""}{po.esource ? ` · ${po.esource}` : ""}</div>
          <div className="text-stone-700">{po.manager ? `Sales manager: ${po.manager}` : "No sales manager set"}{po.estage ? ` · stage: ${po.estage}` : ""}</div>
          {shownRolls.length ? <ul className="mt-2 space-y-0.5">{shownRolls.map((r, i) => <li key={i}>• {r.roll_type || "Roller"}{r.dia && r.fl ? ` ${r.dia} × ${r.fl}` : ""}{r.qty && r.qty !== 1 ? ` · ${r.qty} nos` : ""}{r.coating ? ` · ${r.coating}` : ""}{r.other_spec ? ` · ${r.other_spec}` : ""}</li>)}</ul> : <Empty>No roller details on the enquiry yet.</Empty>}
          {po.esource === "Email" && po.estage === "po" && !quotes.length && !drawings.length ? <div className="mt-2 rounded-md bg-amber-50 px-2 py-1.5 text-[12.5px] text-amber-950">This enquiry was made from the PO itself. If you already have the real enquiry, open this one, use the <b>⋯</b> menu and <b>Merge into another enquiry</b>.</div> : null}
        </Card>

        <Card title="Drawings and files" action={<AddFilesBox enquiryId={eid} fixedKind="drawing" label="Upload drawing(s)" />}>
          <ul className="space-y-1">
            {file ? <li>📄 <a href={file} target="_blank" className={a}>The PO file</a></li> : null}
            {drawings.map((d) => { const h = docHref(d.url); return <li key={d.id}>📐 {h ? <a href={h} target="_blank" className={a}>{d.name || "Drawing"}</a> : d.name || "Drawing"} <span className="text-stone-500">· {day(d.at)}</span></li>; })}
            {otherDocs.slice(0, 8).map((d) => { const h = docHref(d.url); return <li key={d.id}>📎 {h ? <a href={h} target="_blank" className="font-medium text-stone-800 underline-offset-2 hover:underline">{d.name || d.kind}</a> : d.name || d.kind} <span className="text-stone-500">· {d.kind}</span></li>; })}
          </ul>
          {!drawings.length ? <Empty>No drawing yet.</Empty> : null}
        </Card>

        <Card title="Costing">
          {costs.length ? <ul className="space-y-1">{costs.map((c, i) => <li key={i}>{c.status === "approved" ? "Approved ✓" : c.status === "draft" ? "Draft" : c.status ?? "—"}{c.total != null ? ` · Rs ${Math.round(c.total).toLocaleString("en-IN")}` : ""}</li>)}</ul> : <Empty>No costing made.</Empty>}
          <div className="mt-2"><Link href={`/enquiries/${eid}/costing`} className={a}>{costs.length ? "See costing" : "Generate costing"}</Link></div>
        </Card>

        <Card title="Quotation" action={<Link href={`/enquiries/${eid}/quote`} className={a}>Make quotation</Link>}>
          {quotes.length ? <ul className="space-y-1">{quotes.map((q) => <li key={q.id}><Link href={`/quotes/${q.id}`} className={a}>{noPrefix(q.quote_no)}{q.revision > 0 ? ` Rev ${q.revision}` : ""}</Link> · {day(q.d)} · {inr(q.subtotal)}{q.id === po.quote_id ? <span className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-900">this PO is linked to it</span> : null}</li>)}</ul> : <Empty>No quotation on this order.</Empty>}
          {!po.quote_id && quotes.length ? <div className="mt-2 text-[12.5px] text-amber-900">The PO is not linked to a quotation. Link it from the enquiry page.</div> : null}
        </Card>

        <Card title="Proforma invoice (PI)" action={<Link href={`/pi/new?enquiry=${eid}`} className={a}>Make a PI</Link>}>
          {pis.length ? <ul className="space-y-1">{pis.map((p) => <li key={p.id}><Link href={`/pi/${p.id}`} className={a}>{noPrefix(p.pi_no) || "PI"}{p.revision > 0 ? ` · Rev ${p.revision}` : ""}</Link> · {day(p.d)} · {inr(p.amount)} · {p.sent ? "Sent" : "Not sent yet"}</li>)}</ul> : <Empty>No PI made yet.</Empty>}
        </Card>

        <Card title="Challan and job cards" action={<Link href={`/desk/challan/new?enquiry=${eid}`} className={a}>Upload a challan</Link>}>
          {cards.length ? <ul className="space-y-1">{cards.map((c) => { const f = docHref(c.file_url); return <li key={c.id}><Link href={`/jobwork/${c.client_id}?show=all&open=${c.id}`} className={a}>{c.challan_in_no || "no number"}</Link>{c.job_no ? ` · job card ${c.job_no}` : ""}{c.d ? ` · ${day(c.d)}` : ""}{f ? <> · <a href={f} target="_blank" className="underline">file</a></> : null}</li>; })}</ul> : <Empty>No challan yet.</Empty>}
        </Card>

        <Card title="Invoice and payments">
          {invoices.length ? <ul className="space-y-1">{invoices.map((v, i) => <li key={i}>Invoice {v.invoice_no ?? "—"} · {day(v.d)} · {inr(v.amount)}</li>)}</ul> : <Empty>No invoice yet.</Empty>}
          {pays.length ? <ul className="mt-2 space-y-1 border-t border-stone-200 pt-2">{pays.map((p, i) => <li key={i}>Received {inr(p.amount)}{p.on ? ` · ${day(p.on)}` : ""}{p.mode ? ` · ${p.mode}` : ""}{p.reference ? ` · ${p.reference}` : ""}</li>)}</ul> : <div className="mt-2 border-t border-stone-200 pt-2 text-stone-500">No payment recorded.</div>}
          {invoices.length || pays.length ? <div className="mt-2 font-semibold">Received {inr(paidTotal)}{invTotal ? ` of ${inr(invTotal)} invoiced` : ""}</div> : null}
        </Card>

        <Card title="Mails" action={<Link href={`/enquiries/${eid}`} className={a}>All mails</Link>}>
          {mails.length ? <ul className="space-y-1">{mails.map((m, i) => <li key={i} className="truncate"><span className="text-stone-500">{m.at ? fmtDate(m.at.slice(0, 10)) : ""} · {m.direction === "out" ? "sent" : m.direction === "in" ? "received" : m.direction ?? ""}</span> · {m.subject || "(no subject)"}</li>)}</ul> : <Empty>No mail is tied to this order.</Empty>}
        </Card>

        <div className="md:col-span-2"><Card title="Add to this order: upload or link a paper you already have"><AddToOrder enquiryId={eid} /></Card></div>

        {otherPos.length ? (
          <Card title="Other POs on this order">
            <ul className="space-y-1">{otherPos.map((o) => <li key={o.id}><Link href={`/po/${o.id}`} className={a}>{o.po_no ?? "no number"}</Link> · {day(o.d)} · {inr(o.value)}</li>)}</ul>
          </Card>
        ) : null}
      </div>
    </>
  );
}
