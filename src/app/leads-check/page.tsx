import Link from "@/components/NoPrefetchLink";
import LiveSearch from "@/components/LiveSearch";
import { query } from "@/lib/db";
import { PageHead, fmtDate } from "@/components/ui";
import { hideAiNot, markLead } from "@/lib/reviewActions";

export const dynamic = "force-dynamic";
type SP = Promise<Record<string, string | undefined>>;
const short = (d: string | null) => (d ? fmtDate(d).replace(/ 20(\d\d)$/, " ’$1") : "—");

const FILTERS = [
  { k: "ai_customer", l: "Looks like a customer" },
  { k: "ai_maybe", l: "Unsure" },
  { k: "ai_not", l: "Looks not a customer" },
  { k: "new", l: "Not checked yet" },
  { k: "info", l: "Info mail only" },
  { k: "both", l: "Marketing + info mail" },
  { k: "mkt", l: "Marketing mail only" },
  { k: "done", l: "Already checked" },
  { k: "tally", l: "Tally clients" },
] as const;

interface Lead { verdict: string | null; why: string | null; id: number; name: string; mk: number; inf: number; enq: number; last: string | null; checked: boolean; people: string | null }
interface Mail { client_id: number; mailbox: string | null; sent_at: string; from_addr: string | null; from_name: string | null; subject: string | null; snippet: string | null; direction: string | null }

export default async function CheckLeads({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const f = FILTERS.some((x) => x.k === sp.f) ? sp.f! : "ai_customer";
  const q = (sp.q ?? "").trim();
  const page = Math.max(0, parseInt(sp.p ?? "0", 10) || 0);
  const PER = 40;

  const cond = f === "ai_customer" ? "c.ai_verdict='customer' AND NOT c.lead_checked" : f === "ai_maybe" ? "(c.ai_verdict='maybe' OR c.ai_verdict IS NULL) AND NOT c.lead_checked" : f === "ai_not" ? "c.ai_verdict='not' AND NOT c.lead_checked" : f === "tally" ? "TRUE" : f === "info" ? "x.inf>0 AND x.mk=0" : f === "both" ? "x.inf>0 AND x.mk>0" : f === "mkt" ? "x.mk>0 AND x.inf=0" : f === "done" ? "c.lead_checked" : "NOT c.lead_checked";
  const base = `FROM clients c LEFT JOIN LATERAL (SELECT count(*) FILTER (WHERE COALESCE(m.mailbox,'marketing')<>'info')::int AS mk, count(*) FILTER (WHERE m.mailbox='info')::int AS inf, max(m.sent_at) AS last
                  FROM emails m WHERE m.client_id=c.id) x ON true
                WHERE NOT c.hidden AND NOT c.not_a_company AND ${f === "tally" ? "c.in_tally AND c.tally_match IN ('exact','auto','created')" : "NOT c.in_tally"} AND ${cond} AND ($1='' OR c.name ILIKE '%'||$1||'%')`;
  const total = (await query<{ n: number }>(`SELECT count(*)::int AS n ${base}`, [q]))[0]?.n ?? 0;
  const leads = await query<Lead>(
    `SELECT c.id, c.name, c.ai_verdict AS verdict, c.ai_reason AS why, x.mk, x.inf, x.last::text AS last, c.lead_checked AS checked,
            (SELECT count(*)::int FROM enquiries e WHERE e.client_id=c.id AND e.duplicate_of IS NULL) AS enq,
            (SELECT string_agg(DISTINCT COALESCE(ct.name, ct.email), ', ') FROM (SELECT * FROM contacts WHERE client_id=c.id LIMIT 2) ct) AS people
     ${base} ORDER BY (x.mk + x.inf) DESC, x.last DESC NULLS LAST LIMIT ${PER} OFFSET ${page * PER}`, [q]);
  const ids = leads.map((l) => l.id);
  const mails = ids.length ? await query<Mail>(
    `SELECT client_id, mailbox, sent_at::text, from_addr, from_name, subject, left(regexp_replace(COALESCE(snippet, body_text, ''), '\\s+', ' ', 'g'), 160) AS snippet, direction
     FROM (SELECT m.*, row_number() OVER (PARTITION BY client_id ORDER BY sent_at DESC) rn FROM emails m WHERE client_id = ANY($1::int[])) m WHERE rn <= 6 ORDER BY client_id, sent_at DESC`, [ids]) : [];
  const byClient = new Map<number, Mail[]>();
  for (const m of mails) byClient.set(m.client_id, [...(byClient.get(m.client_id) ?? []), m]);

  const href = (o: Record<string, string>) => `/leads-check?${new URLSearchParams({ f, ...(q ? { q } : {}), ...o }).toString()}`;
  const back = href(page ? { p: String(page) } : {});
  const btn = "rounded-md border px-2.5 py-1 text-[12px] font-semibold";

  return (
    <>
      <PageHead title="Check leads" sub="Companies with their latest mails, to check by hand. Leads: make a client, keep, or hide. Tally clients: the companies from your four Tally sheets, to check their mail and journey." />
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {FILTERS.map((x) => (
          <Link key={x.k} href={`/leads-check?f=${x.k}${q ? `&q=${encodeURIComponent(q)}` : ""}`} className={`rounded-xl border px-3 py-1.5 text-[13px] ${f === x.k ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white hover:border-stone-600"}`}>{x.l}</Link>
        ))}
        <form method="get" action="/leads-check" className="ml-auto flex items-center gap-1.5 text-[13px]">
          <input type="hidden" name="f" value={f} />
          <LiveSearch name="q" defaultValue={q} placeholder="Search a company…" className="w-56 rounded-md border border-stone-300 bg-white px-2.5 py-1" />
          <button className="rounded-md border border-stone-300 bg-white px-2.5 py-1 font-semibold">Search</button>
        </form>
      </div>
      {f === "ai_not" && total > 0 && (
        <form action={hideAiNot} className="mb-2"><button className="rounded-md border border-red-200 bg-white px-3 py-1.5 text-[13px] font-semibold text-red-700 hover:bg-red-50">Hide all {total} that look not a customer (companies with a quotation or PO are kept)</button></form>
      )}
      <p className="mb-2 text-[12px] text-stone-600">{total} compan{total === 1 ? "y" : "ies"} · most mail first · showing {page * PER + 1}–{Math.min(total, page * PER + PER)}</p>

      <div className="space-y-1.5">
        {leads.map((l) => (
          <details key={l.id} className="rounded-lg border border-stone-200 bg-white">
            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[13px] [&::-webkit-details-marker]:hidden">
              <span className="text-stone-400">▸</span>
              <span className="font-semibold text-stone-950">{l.name}</span>
              {l.mk > 0 && <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[11px] font-semibold text-sky-900">marketing {l.mk}</span>}
              {l.inf > 0 && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">info {l.inf}</span>}
              <span className="text-stone-600">{l.enq} enquir{l.enq === 1 ? "y" : "ies"}</span>
              {l.people && <span className="text-stone-500">{l.people}</span>}
              {l.verdict && <span className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${l.verdict === "customer" ? "bg-emerald-100 text-emerald-900" : l.verdict === "not" ? "bg-red-100 text-red-800" : "bg-stone-200 text-stone-700"}`}>{l.verdict === "customer" ? "looks like a customer" : l.verdict === "not" ? "looks not a customer" : "unsure"}{l.why ? ` · ${l.why}` : ""}</span>}
              {l.checked && <span className="rounded bg-stone-200 px-1.5 py-0.5 text-[11px] font-semibold text-stone-700">checked</span>}
              <span className="ml-auto whitespace-nowrap text-[11px] text-stone-600">last mail {short(l.last)}</span>
            </summary>
            <div className="border-t border-stone-100 px-3 pb-3 pt-2">
              <div className="space-y-1">
                {(byClient.get(l.id) ?? []).map((m, i) => (
                  <div key={i} className="rounded-md bg-stone-50 px-2.5 py-1.5 text-[12px]">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded px-1 text-[10px] font-bold ${m.mailbox === "info" ? "bg-amber-100 text-amber-900" : "bg-sky-100 text-sky-900"}`}>{m.mailbox === "info" ? "INFO" : "MARKETING"}</span>
                      <span className="text-stone-500">{short(m.sent_at)}</span>
                      <span className="text-stone-600">{m.direction === "out" || m.direction === "sent" ? "we sent" : m.from_name || m.from_addr}</span>
                      <span className="font-medium text-stone-900">{m.subject}</span>
                    </div>
                    {m.snippet && <div className="mt-0.5 text-stone-600">{m.snippet}</div>}
                  </div>
                ))}
                {(byClient.get(l.id) ?? []).length === 0 && <div className="text-[12px] text-stone-500">No mails linked to this company.</div>}
              </div>
              <form action={markLead} className="mt-2 flex flex-wrap items-center gap-2">
                <input type="hidden" name="id" value={l.id} />
                <input type="hidden" name="back" value={back} />
                {f === "tally" ? (
                  <>
                    <button name="op" value="keep" className={`${btn} border-stone-300 bg-white text-stone-900 hover:bg-stone-50`}>Checked</button>
                    <button name="op" value="unclient" className={`${btn} border-amber-300 bg-white text-amber-800 hover:bg-amber-50`}>Not a Tally client — move to leads</button>
                    <button name="op" value="hide" className={`${btn} border-red-200 bg-white text-red-700 hover:bg-red-50`}>Hide company</button>
                  </>
                ) : (
                  <>
                    <button name="op" value="keep" className={`${btn} border-stone-300 bg-white text-stone-900 hover:bg-stone-50`}>Keep as lead</button>
                    <button name="op" value="hide" className={`${btn} border-red-200 bg-white text-red-700 hover:bg-red-50`}>Not a customer — hide</button>
                  </>
                )}
                <Link href={`/clients/${l.id}`} className="ml-auto text-[12px] text-stone-600 underline hover:text-red-700">Open company</Link>
              </form>
            </div>
          </details>
        ))}
        {leads.length === 0 && <div className="rounded-lg border border-dashed border-stone-300 p-6 text-center text-[13px] text-stone-600">Nothing here.</div>}
      </div>

      <div className="mt-3 flex gap-2 text-[13px]">
        {page > 0 && <Link href={href({ p: String(page - 1) })} className="rounded-md border border-stone-300 bg-white px-3 py-1 font-semibold">← Previous</Link>}
        {(page + 1) * PER < total && <Link href={href({ p: String(page + 1) })} className="rounded-md border border-stone-300 bg-white px-3 py-1 font-semibold">Next →</Link>}
      </div>
    </>
  );
}
