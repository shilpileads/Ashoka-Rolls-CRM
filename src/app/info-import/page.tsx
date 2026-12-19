import Link from "@/components/NoPrefetchLink";
import { query } from "@/lib/db";
import { PageHead, fmtDate } from "@/components/ui";
import { inrShort } from "@/lib/estimate";
import { hideCompanies } from "@/lib/reviewActions";

export const dynamic = "force-dynamic";
type SP = Promise<Record<string, string | undefined>>;
const short = (d: string | null) => (d ? fmtDate(d).replace(/ 20(\d\d)$/, " ’$1") : "—");

// "Only in info@": every mail behind the record came from the info@ mailbox; none of it was in marketing@.
const INFO_ENQ = `SELECT e.id FROM enquiries e WHERE e.duplicate_of IS NULL
  AND EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND m.mailbox='info')
  AND NOT EXISTS (SELECT 1 FROM emails m WHERE m.enquiry_id=e.id AND COALESCE(m.mailbox,'marketing')<>'info')`;
const INFO_CO = `SELECT c.id FROM clients c WHERE NOT c.hidden AND COALESCE(c.tally_match,'')<>'exact'
  AND EXISTS (SELECT 1 FROM emails m WHERE m.client_id=c.id AND m.mailbox='info')
  AND NOT EXISTS (SELECT 1 FROM emails m WHERE m.client_id=c.id AND COALESCE(m.mailbox,'marketing')<>'info')`;

const TABS = [
  { k: "enquiries", l: "Enquiries" }, { k: "companies", l: "Companies" }, { k: "quotes", l: "Quotations" },
  { k: "pos", l: "POs" }, { k: "pis", l: "Proformas" }, { k: "invoices", l: "Invoices" },
] as const;

export default async function InfoImport({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const v = TABS.some((t) => t.k === sp.v) ? sp.v! : "enquiries";
  const year = /^\d{4}$/.test(sp.year ?? "") ? sp.year! : "";

  const n = async (sql: string) => (await query<{ n: number }>(`SELECT count(*)::int AS n FROM (${sql}) x`))[0]?.n ?? 0;
  const counts = {
    enquiries: await n(INFO_ENQ),
    companies: await n(INFO_CO),
    quotes: await n(`SELECT q.id FROM quotes q WHERE q.enquiry_id IN (${INFO_ENQ})`),
    pos: await n(`SELECT p.id FROM purchase_orders p WHERE p.enquiry_id IN (${INFO_ENQ})`),
    pis: await n(`SELECT p.id FROM proforma_invoices p WHERE p.enquiry_id IN (${INFO_ENQ})`),
    invoices: await n(`SELECT p.id FROM invoices p WHERE p.enquiry_id IN (${INFO_ENQ})`),
  };
  const yr = year ? ` AND to_char(%D%,'YYYY')='${year}'` : "";

  let rows: Record<string, unknown>[] = [];
  if (v === "enquiries") {
    rows = await query(
      `SELECT e.id, e.enquiry_date::text AS d, c.id AS cid, c.name AS company, c.in_tally, e.enquiry_type AS typ, e.jobwork_types AS jw, e.stage, e.status, e.no_enquiry_on_file AS noenq, e.client_ref,
              (SELECT r.roll_type FROM enquiry_rolls r WHERE r.enquiry_id=e.id ORDER BY r.line_no LIMIT 1) AS roll,
              (SELECT count(*)::int FROM quotes q WHERE q.enquiry_id=e.id) AS q, (SELECT count(*)::int FROM purchase_orders p WHERE p.enquiry_id=e.id) AS po,
              (SELECT count(*)::int FROM proforma_invoices p WHERE p.enquiry_id=e.id) AS pi, (SELECT count(*)::int FROM invoices p WHERE p.enquiry_id=e.id) AS inv,
              (SELECT count(*)::int FROM emails m WHERE m.enquiry_id=e.id) AS mails
       FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id IN (${INFO_ENQ})${yr.replace("%D%", "e.enquiry_date")} ORDER BY e.enquiry_date DESC LIMIT 600`);
  } else if (v === "companies") {
    rows = await query(
      `SELECT c.id, c.name, c.in_tally, c.customer_type,
              (SELECT count(*)::int FROM enquiries e WHERE e.client_id=c.id AND e.duplicate_of IS NULL) AS enq,
              (SELECT count(*)::int FROM emails m WHERE m.client_id=c.id) AS mails,
              (SELECT min(m.sent_at)::text FROM emails m WHERE m.client_id=c.id) AS first, (SELECT max(m.sent_at)::text FROM emails m WHERE m.client_id=c.id) AS last,
              (SELECT string_agg(DISTINCT COALESCE(ct.name, ct.email), ', ') FROM (SELECT * FROM contacts WHERE client_id=c.id LIMIT 3) ct) AS people
       FROM clients c WHERE c.id IN (${INFO_CO}) ORDER BY (SELECT max(m.sent_at) FROM emails m WHERE m.client_id=c.id) DESC LIMIT 600`);
  } else {
    const tbl = { quotes: ["quotes", "q", "quote_no", "quote_date", "subtotal"], pos: ["purchase_orders", "p", "po_no", "po_date", "value"], pis: ["proforma_invoices", "p", "pi_no", "pi_date", "amount"], invoices: ["invoices", "p", "invoice_no", "invoice_date", "amount"] }[v as "quotes" | "pos" | "pis" | "invoices"];
    rows = await query(
      `SELECT ${tbl[1]}.id, ${tbl[1]}.${tbl[2]} AS no, ${tbl[1]}.${tbl[3]}::text AS d, ${tbl[1]}.${tbl[4]}::float8 AS amt, e.id AS eid, c.id AS cid, c.name AS company, e.enquiry_type AS typ
       FROM ${tbl[0]} ${tbl[1]} JOIN enquiries e ON e.id=${tbl[1]}.enquiry_id JOIN clients c ON c.id=e.client_id
       WHERE ${tbl[1]}.enquiry_id IN (${INFO_ENQ})${yr.replace("%D%", `${tbl[1]}.${tbl[3]}`)} ORDER BY ${tbl[1]}.${tbl[3]} DESC NULLS LAST LIMIT 600`);
  }
  const years = (await query<{ y: string; n: number }>(`SELECT to_char(e.enquiry_date,'YYYY') AS y, count(*)::int AS n FROM enquiries e WHERE e.id IN (${INFO_ENQ}) GROUP BY 1 ORDER BY 1 DESC`));
  const href = (o: Record<string, string>) => `/info-import?${new URLSearchParams({ v, ...(year ? { year } : {}), ...o }).toString()}`;
  const th = "px-2 py-1.5 text-left";

  return (
    <>
      <PageHead title="Added from info@" sub="Only what came from the info@ mailbox and was not in marketing@: every mail behind each record is an info@ mail." />
      <div className="mb-3 flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link key={t.k} href={`/info-import?v=${t.k}`} className={`rounded-xl border px-3 py-1.5 text-[13px] ${v === t.k ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white text-stone-900 hover:border-stone-600"}`}>
            {t.l} <b className="ml-1 tabular-nums">{counts[t.k]}</b>
          </Link>
        ))}
      </div>
      {v !== "companies" && (
        <div className="mb-2 flex flex-wrap items-center gap-1.5 text-[12px]">
          <span className="font-semibold text-stone-600">Year</span>
          <Link href={href({ year: "" }).replace("year=&", "").replace("&year=", "")} className={`rounded-full border px-2 py-0.5 ${!year ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300"}`}>All</Link>
          {years.map((y) => <Link key={y.y} href={href({ year: y.y })} className={`rounded-full border px-2 py-0.5 ${year === y.y ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 hover:border-stone-600"}`}>{y.y} <b>{y.n}</b></Link>)}
        </div>
      )}
      {v === "companies" && <p className="mb-2 text-[12px] text-stone-700">Some of these were made from senders of business mail and may not be real customers (a web domain, a greeting, a promoter). The doubtful ones are ticked: press <b>Hide ticked companies</b> to remove them and their enquiries from every list (they can be restored).</p>}
      <form action={hideCompanies}>
      {v === "companies" && <div className="mb-1.5"><button className="rounded-md border border-red-200 bg-white px-2.5 py-1 text-[12px] font-semibold text-red-700 hover:bg-red-50">Hide ticked companies</button></div>}
      <div className="max-h-[70vh] overflow-auto rounded-xl border border-stone-300 bg-white">
        <table className="w-full text-[12.5px]">
          <thead className="sticky top-0 bg-stone-50 text-[10px] uppercase tracking-wider text-stone-600">
            {v === "enquiries" && <tr><th className={th}>Received</th><th className={th}>Company</th><th className={th}>Work</th><th className={th}>Stage</th><th className="px-2 text-right">Quotes</th><th className="px-2 text-right">POs</th><th className="px-2 text-right">PIs</th><th className="px-2 text-right">Invoices</th><th className="px-2 text-right">Mails</th></tr>}
            {v === "companies" && <tr><th className="w-8 px-2" /><th className={th}>Company</th><th className={th}>People</th><th className="px-2 text-right">Enquiries</th><th className="px-2 text-right">Mails</th><th className={th}>First mail</th><th className={th}>Last mail</th></tr>}
            {!["enquiries", "companies"].includes(v) && <tr><th className={th}>Number</th><th className={th}>Date</th><th className={th}>Company</th><th className={th}>Work</th><th className="px-2 text-right">Amount</th></tr>}
          </thead>
          <tbody>
            {v === "enquiries" && rows.map((r) => (
              <tr key={String(r.id)} className="border-t border-stone-100">
                <td className="whitespace-nowrap px-2 py-1">{short(r.d as string)}</td>
                <td className="px-2 py-1"><Link href={`/enquiries/${r.id}`} className="font-medium text-stone-950 hover:text-red-700">{String(r.company)}</Link> <span className={`ml-1 rounded px-1 text-[9px] font-bold ${r.in_tally ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}>{r.in_tally ? "CLIENT" : "LEAD"}</span>{r.noenq ? <span className="ml-1 rounded bg-stone-200 px-1 text-[9px] font-semibold text-stone-700">QUOTE ONLY</span> : null}</td>
                <td className="px-2 py-1 text-stone-700">{[r.typ === "new_roll" ? "New roll" : "Jobwork", r.typ === "jobwork" ? r.jw : null, r.roll].filter(Boolean).join(" · ")}{r.client_ref ? <span className="ml-1 text-stone-500">[{String(r.client_ref)}]</span> : null}</td>
                <td className="px-2 py-1 capitalize">{String(r.stage)}</td>
                <td className="px-2 text-right tabular-nums">{String(r.q)}</td><td className="px-2 text-right tabular-nums">{String(r.po)}</td><td className="px-2 text-right tabular-nums">{String(r.pi)}</td><td className="px-2 text-right tabular-nums">{String(r.inv)}</td><td className="px-2 text-right tabular-nums">{String(r.mails)}</td>
              </tr>
            ))}
            {v === "companies" && rows.map((r) => (
              <tr key={String(r.id)} className="border-t border-stone-100">
                <td className="px-2"><input type="checkbox" name="pick" value={String(r.id)} defaultChecked={/(^dear\b|\.(com|in|net|org)\b|^www|ashoka|unknown|automation|digital|marketing|seo|travel)/i.test(String(r.name))} className="accent-red-600" /></td>
                <td className="px-2 py-1"><Link href={`/clients/${r.id}`} className="font-medium text-stone-950 hover:text-red-700">{String(r.name)}</Link> <span className={`ml-1 rounded px-1 text-[9px] font-bold ${r.in_tally ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}>{r.in_tally ? "CLIENT" : "LEAD"}</span></td>
                <td className="px-2 py-1 text-stone-700">{String(r.people ?? "—")}</td>
                <td className="px-2 text-right tabular-nums">{String(r.enq)}</td><td className="px-2 text-right tabular-nums">{String(r.mails)}</td>
                <td className="whitespace-nowrap px-2 py-1">{short(r.first as string)}</td><td className="whitespace-nowrap px-2 py-1">{short(r.last as string)}</td>
              </tr>
            ))}
            {!["enquiries", "companies"].includes(v) && rows.map((r) => (
              <tr key={String(r.id)} className="border-t border-stone-100">
                <td className="px-2 py-1 font-medium">{String(r.no ?? "—")}</td><td className="whitespace-nowrap px-2 py-1">{short(r.d as string)}</td>
                <td className="px-2 py-1"><Link href={`/enquiries/${r.eid}`} className="hover:text-red-700">{String(r.company)}</Link></td>
                <td className="px-2 py-1 text-stone-700">{r.typ === "new_roll" ? "New roll" : "Jobwork"}</td>
                <td className="px-2 text-right tabular-nums">{r.amt ? inrShort(Number(r.amt)) : "—"}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={9} className="py-6 text-center text-stone-600">Nothing here.</td></tr>}
          </tbody>
        </table>
      </div>
      </form>
      <p className="mt-2 text-[11px] text-stone-500">Shows the newest 600. Records that also appear in marketing@ mail (for example a request that was forwarded there) are not listed here.</p>
    </>
  );
}
