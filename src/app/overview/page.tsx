import Link from "@/components/NoPrefetchLink";
import { query } from "@/lib/db";
import { PageHead } from "@/components/ui";
import { STAGES } from "@/lib/stages";

const inr = (v: number) => (v >= 1e7 ? `₹${(v / 1e7).toFixed(2)} Cr` : v >= 1e5 ? `₹${(v / 1e5).toFixed(1)} L` : `₹${Math.round(v).toLocaleString("en-IN")}`);
const N = (v: number | null | undefined) => (v ?? 0).toLocaleString("en-IN");

function Tile({ label, n, href, sub, tone = "text-stone-950" }: { label: string; n: string | number; href: string; sub?: string; tone?: string }) {
  return (
    <Link href={href} className="block rounded-xl border border-stone-300 bg-white px-4 py-3 shadow-[0_1px_2px_rgba(28,25,23,0.06)] hover:border-stone-500">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-stone-600">{label}</div>
      <div className={`text-3xl font-semibold tabular-nums ${tone}`}>{n}</div>
      {sub && <div className="text-xs text-stone-500">{sub}</div>}
    </Link>
  );
}
const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="mb-7"><h2 className="mb-2 text-sm font-semibold uppercase tracking-wide text-stone-700">{title}</h2>{children}</section>
);

export default async function Overview() {
  const [co] = await query<{ clients: number; leads: number; c_enq: number; l_enq: number; c_quo: number; l_quo: number }>(`
    WITH c AS (SELECT * FROM clients WHERE NOT hidden AND NOT not_a_company)
    SELECT count(*) FILTER (WHERE in_tally)::int AS clients, count(*) FILTER (WHERE NOT in_tally)::int AS leads,
      count(*) FILTER (WHERE in_tally AND EXISTS (SELECT 1 FROM enquiries e WHERE e.client_id=c.id AND e.duplicate_of IS NULL))::int AS c_enq,
      count(*) FILTER (WHERE NOT in_tally AND EXISTS (SELECT 1 FROM enquiries e WHERE e.client_id=c.id AND e.duplicate_of IS NULL))::int AS l_enq,
      count(*) FILTER (WHERE in_tally AND EXISTS (SELECT 1 FROM enquiries e JOIN quotes q ON q.enquiry_id=e.id WHERE e.client_id=c.id AND NOT q.is_test))::int AS c_quo,
      count(*) FILTER (WHERE NOT in_tally AND EXISTS (SELECT 1 FROM enquiries e JOIN quotes q ON q.enquiry_id=e.id WHERE e.client_id=c.id AND NOT q.is_test))::int AS l_quo
    FROM c`);
  const stages = await query<{ stage: string; c: number; l: number }>(`
    SELECT e.stage, count(*) FILTER (WHERE cl.in_tally)::int AS c, count(*) FILTER (WHERE NOT cl.in_tally)::int AS l
    FROM enquiries e JOIN clients cl ON cl.id=e.client_id WHERE NOT cl.hidden AND e.duplicate_of IS NULL GROUP BY 1`);
  const [qs] = await query<{ orig: number; rev: number; sent: number; draft: number; val_c: number; val_l: number; q_enq_c: number; q_enq_l: number }>(`
    SELECT count(DISTINCT e.id) FILTER (WHERE cl.in_tally)::int AS q_enq_c, count(DISTINCT e.id) FILTER (WHERE NOT cl.in_tally)::int AS q_enq_l,
      count(*) FILTER (WHERE q.revision=0)::int AS orig, count(*) FILTER (WHERE q.revision>0)::int AS rev,
      count(*) FILTER (WHERE q.sent_at IS NOT NULL OR q.status='sent')::int AS sent, count(*) FILTER (WHERE q.status='draft')::int AS draft,
      COALESCE(sum(q.subtotal) FILTER (WHERE cl.in_tally AND q.status<>'superseded'),0)::float8 AS val_c, COALESCE(sum(q.subtotal) FILTER (WHERE NOT cl.in_tally AND q.status<>'superseded'),0)::float8 AS val_l
    FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients cl ON cl.id=e.client_id WHERE NOT q.is_test AND NOT cl.hidden AND e.duplicate_of IS NULL`);
  const work = await query<{ t: string; n: number }>(`
    SELECT COALESCE(e.enquiry_type,'other') AS t, count(DISTINCT q.id)::int AS n FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id WHERE NOT q.is_test AND q.revision=0 GROUP BY 1 ORDER BY 2 DESC`);
  const rollers = await query<{ t: string; n: number }>(`
    SELECT r.roll_type AS t, count(DISTINCT q.id)::int AS n FROM quotes q JOIN enquiry_rolls r ON r.enquiry_id=q.enquiry_id WHERE NOT q.is_test AND q.revision=0 AND r.roll_type IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 8`);
  const sm = new Map(stages.map((s) => [s.stage, s]));
  const eC = stages.reduce((a, s) => a + s.c, 0), eL = stages.reduce((a, s) => a + s.l, 0);
  const th = "px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-stone-600";
  const td = "border-t border-stone-200 px-3 py-2 tabular-nums";
  const a = "font-semibold text-stone-950 hover:text-red-700";

  return (
    <>
      <PageHead title="Numbers" sub="" />
      <Section title="Companies">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Tile label="All companies" n={N(co.clients + co.leads)} href="/clients?tally=all&period=all" />
          <Tile label="Existing clients (in Tally)" n={N(co.clients)} href="/clients?tally=in&period=all" sub={`${N(co.c_enq)} have enquired · ${N(co.c_quo)} quoted`} tone="text-emerald-800" />
          <Tile label="Leads" n={N(co.leads)} href="/clients?tally=out&period=all" sub={`${N(co.l_enq)} have enquired · ${N(co.l_quo)} quoted`} tone="text-sky-800" />
        </div>
      </Section>
      <Section title="Enquiries">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Tile label="All enquiries" n={N(eC + eL)} href="/enquiries?tally=in&tally=out" />
          <Tile label="From existing clients" n={N(eC)} href="/enquiries?tally=in" tone="text-emerald-800" />
          <Tile label="From new leads" n={N(eL)} href="/enquiries?tally=out" tone="text-sky-800" />
        </div>
        <div className="mt-3 overflow-x-auto rounded-xl border border-stone-300 bg-white">
          <table className="w-full max-w-3xl text-sm">
            <thead><tr><th className={th}>Where it stands</th><th className={`${th} text-right`}>Existing clients</th><th className={`${th} text-right`}>New leads</th><th className={`${th} text-right`}>Total</th></tr></thead>
            <tbody>
              {STAGES.map((s) => { const r = sm.get(s.key); const c = r?.c ?? 0, l = r?.l ?? 0; return (
                <tr key={s.key}>
                  <td className={`${td} font-medium`}>{s.label}</td>
                  <td className={`${td} text-right`}><Link className={a} href={`/enquiries?stage=${s.key}&tally=in`}>{N(c)}</Link></td>
                  <td className={`${td} text-right`}><Link className={a} href={`/enquiries?stage=${s.key}&tally=out`}>{N(l)}</Link></td>
                  <td className={`${td} text-right`}><Link className={a} href={`/enquiries?stage=${s.key}&tally=in&tally=out`}>{N(c + l)}</Link></td>
                </tr>
              ); })}
            </tbody>
          </table>
        </div>
      </Section>
      <Section title="Quotations">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Tile label="Quotations made" n={N(qs.orig)} href="/quotes?by=number" sub={`${N(qs.rev)} revisions`} />
          <Tile label="Sent to client" n={N(qs.sent)} href="/quotes?by=number&status=sent" />
          <Tile label="Drafts" n={N(qs.draft)} href="/quotes?by=number&status=draft" tone="text-amber-800" />
          <Tile label="Enquiries quoted" n={N(qs.q_enq_c + qs.q_enq_l)} href="/quotes?by=enquiry" sub={`${N(qs.q_enq_c)} clients · ${N(qs.q_enq_l)} leads`} />
          <Tile label="Value quoted · clients" n={inr(qs.val_c)} href="/quotes?by=company&who=in" tone="text-emerald-800" />
          <Tile label="Value quoted · leads" n={inr(qs.val_l)} href="/quotes?by=company&who=out" tone="text-sky-800" />
        </div>
        <div className="mt-3 grid gap-3 lg:grid-cols-2">
          <div className="rounded-xl border border-stone-300 bg-white p-3">
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-stone-600">By type of work</div>
            {work.map((w) => <Link key={w.t} href={`/quotes?by=work&type=${w.t}`} className="flex justify-between border-t border-stone-100 py-1.5 text-sm first:border-0 hover:text-red-700"><span>{w.t === "new_roll" ? "New roll" : w.t === "jobwork" ? "Jobwork" : "Other"}</span><b className="tabular-nums">{N(w.n)}</b></Link>)}
          </div>
          <div className="rounded-xl border border-stone-300 bg-white p-3">
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-stone-600">By type of roller</div>
            {rollers.map((w) => <Link key={w.t} href={`/quotes?by=roller&roller=${encodeURIComponent(w.t)}`} className="flex justify-between border-t border-stone-100 py-1.5 text-sm first:border-0 hover:text-red-700"><span>{w.t}</span><b className="tabular-nums">{N(w.n)}</b></Link>)}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          {[["company", "By company"], ["number", "By quotation number"], ["date", "By date"], ["enquiry", "By enquiry"], ["roller", "By type of roller"], ["work", "By type of work"]].map(([k, l]) => (
            <Link key={k} href={`/quotes?by=${k}`} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 font-medium hover:border-stone-600">{l}</Link>
          ))}
        </div>
      </Section>
    </>
  );
}
