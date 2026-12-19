import Link from "@/components/NoPrefetchLink";
import { query } from "@/lib/db";
import { PageHead, fmtDate } from "@/components/ui";
import { FLAGS, queue, REAL } from "@/lib/checkup";
import { checkupAct } from "@/lib/checkupActions";
import { LOST_REASONS } from "@/lib/lostReasons";

export const dynamic = "force-dynamic";
const btn = "rounded-md border border-stone-300 bg-white px-3 py-1.5 text-[13px] font-semibold text-stone-900 hover:bg-stone-50";
const green = "rounded-md bg-emerald-600 px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-emerald-700";
const fileHref = (u: string) => `/api/file?p=${encodeURIComponent(u.replace(/^file:\/\/\//i, "").replace(/%20/g, " "))}`;

export default async function Checkup({ searchParams }: { searchParams: Promise<{ i?: string; flag?: string; err?: string }> }) {
  const sp = await searchParams; const flag = sp.flag && FLAGS[sp.flag] ? sp.flag : "";
  const all = await queue(); const list = flag ? all.filter((x) => x.flags.includes(flag)) : all;
  const counts: Record<string, number> = {}; for (const x of all) for (const f of x.flags) counts[f] = (counts[f] ?? 0) + 1;
  const wanted = sp.i ? parseInt(sp.i, 10) : NaN; const cur = list.find((x) => x.id === wanted) ?? (Number.isFinite(wanted) ? { id: wanted, flags: [] as string[], company: "", d: null } : list[0]);
  const pos = cur ? list.findIndex((x) => x.id === cur.id) : -1;
  const total = (await query<{ n: number }>(`SELECT count(*)::int AS n FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.duplicate_of IS NULL AND e.binned_at IS NULL AND NOT c.hidden AND ${REAL}`))[0]?.n ?? 0;
  const base = flag ? `&flag=${flag}` : "";

  let body: React.ReactNode = <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">Nothing left to check{flag ? " under this problem" : ""}. </p>;
  if (cur) {
    const e = (await query<any>(`SELECT e.id, e.enquiry_date::text AS d, e.stage, e.status, e.enquiry_type, e.source, e.subject, e.remarks, e.lost_reason, c.id AS cid, c.name AS company, c.in_tally, (SELECT name FROM users u WHERE u.id=e.sales_manager_id) AS mgr FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1`, [cur.id]).catch(() => query<any>(`SELECT e.id, e.enquiry_date::text AS d, e.stage, e.status, e.enquiry_type, e.source, e.subject, e.remarks, e.lost_reason, c.id AS cid, c.name AS company, c.in_tally, NULL AS mgr FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1`, [cur.id])))[0];
    if (e) {
      const [contacts, rolls, quotes, pos2, pis, invs, docs, mails] = await Promise.all([
        query<any>(`SELECT name, email, phone FROM contacts WHERE client_id=$1 ORDER BY id LIMIT 4`, [e.cid]),
        query<any>(`SELECT roll_type, qty, dia, fl, drawing_no, coating FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no, id`, [cur.id]),
        query<any>(`SELECT id, quote_no, revision, quote_date::text AS d, status FROM quotes WHERE enquiry_id=$1 AND is_test IS NOT TRUE ORDER BY quote_date, revision`, [cur.id]),
        query<any>(`SELECT po_no, po_date::text AS d, value FROM purchase_orders WHERE enquiry_id=$1 ORDER BY po_date`, [cur.id]),
        query<any>(`SELECT pi_no, pi_date::text AS d, amount FROM proforma_invoices WHERE enquiry_id=$1 ORDER BY pi_date`, [cur.id]),
        query<any>(`SELECT invoice_no, invoice_date::text AS d, amount FROM invoices WHERE enquiry_id=$1 ORDER BY invoice_date LIMIT 8`, [cur.id]),
        query<any>(`SELECT name, kind, url FROM documents WHERE enquiry_id=$1 ORDER BY id LIMIT 12`, [cur.id]),
        query<any>(`SELECT gmail_msg_id AS mid, sent_at::text AS d, direction, from_addr, to_addr, subject, lower(classification) AS cls, has_attachments, left(snippet,220) AS snip FROM emails WHERE enquiry_id=$1 ORDER BY sent_at LIMIT 12`, [cur.id]),
      ]);
      const flags = cur.flags.length ? cur.flags : [];
      const paperItems = [...quotes.map((q: any) => <div key={"q" + q.id}>Quotation <Link href={`/quotes/${q.id}/pdf`} target="_blank" className="underline">{q.quote_no}{q.revision ? ` Rev ${q.revision}` : ""}</Link> · {q.d ? fmtDate(q.d) : "—"} · {q.status}</div>),
        ...pos2.map((p: any, k: number) => <div key={"p" + k}>PO {p.po_no ?? "—"} · {p.d ? fmtDate(p.d) : "—"}</div>),
        ...pis.map((p: any, k: number) => <div key={"i" + k}>PI {p.pi_no ?? "—"} · {p.d ? fmtDate(p.d) : "—"}</div>),
        ...invs.map((p: any, k: number) => <div key={"v" + k}>Invoice {p.invoice_no ?? "—"} · {p.d ? fmtDate(p.d) : "—"}</div>),
        ...docs.map((d: any, k: number) => <div key={"d" + k}>📎 <a href={fileHref(d.url)} target="_blank" className="underline">{d.name}</a> <span className="text-stone-400">({d.kind})</span></div>)];
      const refile = flags.includes("refile");
      const Hid = ({ op, children, cls = btn, name }: { op: string; children: React.ReactNode; cls?: string; name?: string }) => (
        <form action={checkupAct} className="inline"><input type="hidden" name="id" value={e.id} /><input type="hidden" name="op" value={op} /><input type="hidden" name="flag" value={flag} />{name ? <input type="hidden" name="mid" value={name} /> : null}<button className={cls}>{children}</button></form>);
      body = (
        <div className="space-y-3">
          {sp.err ? <p className="rounded-lg border border-red-200 bg-red-50 p-2 text-sm text-red-800">{sp.err}</p> : null}
          <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div><Link href={`/clients/${e.cid}`} className="text-lg font-semibold text-stone-900 underline decoration-stone-300 hover:text-red-700">{e.company}</Link>
                <div className="text-[13px] text-stone-600">{e.enquiry_type === "new_roll" ? "New roll" : "Job work"} · enquiry {e.d ? fmtDate(e.d) : "no date"} · via {e.source ?? "—"} · stage {e.stage} / {e.status}{e.mgr ? ` · ${e.mgr}` : ""}</div></div>
              <div className="flex gap-2"><Link href={`/enquiries/${e.id}`} className={btn} target="_blank">Open enquiry</Link><Link href={`/enquiries/${e.id}?edit=1#edit`} className={btn} target="_blank">Edit</Link></div>
            </div>
            {e.subject ? <div className="mt-1 text-[13px] text-stone-800">Subject: <b>{e.subject}</b></div> : null}
            {e.remarks ? <div className="text-[13px] text-stone-600">Remarks: {e.remarks}</div> : null}
            <div className="mt-1 text-[13px] text-stone-700">Contact: {contacts.length ? contacts.map((k: any) => `${k.name ?? "—"}${k.email ? " <" + k.email + ">" : ""}`).join("; ") : <b className="text-red-700">none saved</b>}</div>
          </div>
          {flags.length ? <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3">{flags.map((f) => <div key={f} className="text-[13px] text-amber-950"><b>{FLAGS[f].label}.</b> {FLAGS[f].advice}</div>)}</div> : null}
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-2xl border border-stone-200 bg-white p-3 text-[13px]"><div className="mb-1 font-semibold text-stone-800">Rollers ({rolls.length})</div>
              {rolls.length ? <table className="w-full"><tbody>{rolls.map((r: any, k: number) => <tr key={k} className="border-t border-stone-100"><td className="py-0.5">{r.roll_type || "—"}</td><td>× {r.qty ?? "—"}</td><td>Ø {r.dia ?? "—"} × {r.fl ?? "—"}</td><td className="text-stone-500">{r.drawing_no ?? ""}{r.coating ? ` · ${r.coating}` : ""}</td></tr>)}</tbody></table> : <span className="text-stone-500">none recorded</span>}</div>
            <div className="rounded-2xl border border-stone-200 bg-white p-3 text-[13px]"><div className="mb-1 font-semibold text-stone-800">Papers</div>
              {paperItems.length ? paperItems : <span className="text-stone-500">no papers</span>}</div>
          </div>
          <div className="rounded-2xl border border-stone-200 bg-white p-3 text-[13px]"><div className="mb-1 font-semibold text-stone-800">Mails ({mails.length})</div>
            {mails.length ? mails.map((m: any) => (
              <div key={m.mid} className="border-t border-stone-100 py-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2"><div><b>{m.direction === "out" ? "Sent" : "Received"}</b> {m.d ? fmtDate(m.d) : ""} · <span className="rounded bg-stone-100 px-1.5 text-[11px]">{m.cls ?? "—"}</span>{m.has_attachments ? " · 📎" : ""} · {m.subject}</div>
                  {refile && m.direction === "out" && m.has_attachments && m.cls !== "quotation" ? <Hid op="refile" name={m.mid} cls={btn}>Refile as quotation mail</Hid> : null}</div>
                <div className="text-stone-500">{m.direction === "out" ? "to " + (m.to_addr ?? "") : "from " + (m.from_addr ?? "")} — {m.snip}</div>
              </div>)) : <span className="text-stone-500">no mail linked</span>}</div>
          <div className="sticky bottom-0 flex flex-wrap items-center gap-2 rounded-2xl border border-stone-300 bg-white/95 p-3 shadow-lg backdrop-blur">
            <Hid op="reviewed" cls={green}>Reviewed ✓ — next</Hid>
            <Hid op="skip">Skip</Hid>
            <form action={checkupAct} className="inline-flex items-center gap-1"><input type="hidden" name="id" value={e.id} /><input type="hidden" name="op" value="lost" /><input type="hidden" name="flag" value={flag} />
              <select name="reason" defaultValue="No response from client" className="rounded-md border border-stone-300 px-2 py-1.5 text-[13px]">{LOST_REASONS.map((x) => <option key={x}>{x}</option>)}</select><button className={btn}>Mark lost — next</button></form>
            <Hid op="dormant">Dormant — next</Hid>
            {["quoted", "revised"].includes(e.stage) && !quotes.length ? <Hid op="toquote">Back to "Quotation due"</Hid> : null}
            {!quotes.length && !pos2.length && !pis.length && !invs.length ? <Hid op="bin" cls="rounded-md border border-red-300 bg-white px-3 py-1.5 text-[13px] font-semibold text-red-700 hover:bg-red-50">Bin (can be restored) — next</Hid> : null}
          </div>
        </div>);
    }
  }
  return (
    <div className="mx-auto max-w-5xl">
      <PageHead title="Enquiry check-up" sub={`${all.length} enquiries still need a look. Content problems are checked on the ${total} real enquiries; journey problems (dates in the wrong order, stage without its paper) are checked on every record, including the Tally ones.`} />
      <div className="mb-3 flex flex-wrap gap-1.5 text-[12px]">
        <Link href="/checkup" className={`rounded-full border px-2.5 py-1 ${!flag ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white"}`}>All problems · {all.length}</Link>
        {Object.entries(FLAGS).sort((a, b) => a[1].sev - b[1].sev).filter(([k]) => counts[k]).map(([k, v]) => (
          <Link key={k} href={`/checkup?flag=${k}`} className={`rounded-full border px-2.5 py-1 ${flag === k ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white"}`}>{v.label} · {counts[k]}</Link>))}
      </div>
      {cur && pos >= 0 ? <div className="mb-2 text-[12px] text-stone-500">{pos + 1} of {list.length} in this list</div> : null}
      {body}
    </div>
  );
}
