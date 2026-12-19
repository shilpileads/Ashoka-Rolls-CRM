import { deskCompanies, deskEnquiries, deskPis, deskQuotations, parseDF, STAGE_LABEL } from "@/lib/desk";
import FindBox from "@/components/desk/FindBox";
import { Crumbs, Empty, Pill, Row, moneyShort, short, Btn } from "@/components/desk/ui";
import Link from "@/components/NoPrefetchLink";
import { redirect } from "next/navigation";
import { askedNumber, quoteSets } from "@/lib/quoteNumber";
import { allQuoteVersions } from "@/lib/quoteVersions";

export const dynamic = "force-dynamic";
const noPrefix = (n: string) => n.replace(/^ARLLP\/[^/]+\/\d{4}-\d{2}\//, "");

/** "Find anything": the same words searched in every folder, the best few of each shown with a link to the whole folder. */
export default async function Find({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const base = parseDF({ q: sp.q });
  const f = { ...base, n: 6 };
  const q = base.q;
  // written like a quotation number (M067, 067): straight to that quotation and its revisions
  if (askedNumber(q)?.sure && quoteSets(await allQuoteVersions(), q).length) redirect(`/desk/quotations?q=${encodeURIComponent(q)}`);
  const [cos, enq, quo, pis] = q ? await Promise.all([deskCompanies(f), deskEnquiries(f), deskQuotations(f), deskPis(f)]) : [[], [], [], []];
  const enc = encodeURIComponent(q);
  const Sec = ({ title, href, n, children }: { title: string; href: string; n: number; children: React.ReactNode }) => n === 0 ? null : (
    <section className="mb-6">
      <div className="mb-2 flex items-center justify-between"><h2 className="text-[13px] font-bold uppercase tracking-wide text-stone-600">{title}</h2><Link href={href} className="text-[13px] font-semibold text-red-700 hover:underline">See all in this folder →</Link></div>
      <div className="space-y-2">{children}</div>
    </section>
  );
  const total = cos.length + enq.length + quo.length + pis.length;
  return (
    <>
      <Crumbs items={[{ label: "Home", href: "/desk" }, { label: "Find" }]} />
      <FindBox defaultValue={q} placeholder="Find anything..." autoFocus />
      {q && total === 0 ? <Empty>Nothing found for &ldquo;{q}&rdquo;. Try fewer words, or just the company name.</Empty> : null}
      <Sec title="Companies" href={`/desk/companies?q=${enc}`} n={cos.length}>
        {cos.slice(0, 5).map((r) => <Row key={r.id} href={`/desk/companies/${r.id}`} title={r.name} facts={<>{r.client ? "Client" : "Lead"}{r.industry ? ` · ${r.industry}` : ""}{r.state ? ` · ${r.state}` : ""}</>} />)}
      </Sec>
      <Sec title="Quotations" href={`/desk/quotations?q=${enc}`} n={quo.length}>
        {quo.slice(0, 5).map(({ top: r }) => (
          <Row key={r.id} href={`/quotes/${r.id}`} title={r.company} sub={<>{r.rollers ?? "Roller"} · {r.work}</>}
            facts={<>Quotation {noPrefix(r.quote_no)}{r.revision > 0 ? ` · Revision ${r.revision}` : ""} · {short(r.d)}{r.value ? ` · ${moneyShort(r.value)}` : ""}</>}
            actions={<><Btn href={`/quotes/${r.id}`}>Open</Btn><Btn href={`/enquiries/${r.enquiry_id}/revise`}>Revise</Btn></>} />
        ))}
      </Sec>
      <Sec title="Enquiries" href={`/desk/enquiries?q=${enc}`} n={enq.length}>
        {enq.slice(0, 5).map((r) => (
          <Row key={r.id} href={`/enquiries/${r.id}`} title={r.company} sub={<>{r.rollers ?? "Roller not read yet"} · {r.work}</>} facts={short(r.d)}
            pill={<Pill tone={r.stage === "enquiry" ? "amber" : "green"}>{STAGE_LABEL[r.stage] ?? r.stage}</Pill>}
            actions={<><Btn href={`/enquiries/${r.id}`}>Open</Btn><Btn href={`/enquiries/${r.id}/costing`}>Costing</Btn></>} />
        ))}
      </Sec>
      <Sec title="PI" href={`/desk/pi?q=${enc}`} n={pis.length}>
        {pis.slice(0, 5).map(({ top: r, older }) => <Row key={r.id} href={`/pi/${r.id}`} title={r.company} facts={<>PI {r.pi_no ?? ""}{(r.rev ?? 0) > 0 ? ` · Revision ${r.rev}` : ""} · {short(r.d)}{r.amount ? ` · ${moneyShort(r.amount)}` : ""}{older.length ? ` · ${older.length} earlier version${older.length > 1 ? "s" : ""}` : ""}</>} pill={r.same_no ? <Pill tone="amber">Same number: {r.same_no}</Pill> : undefined} />)}
      </Sec>
    </>
  );
}
