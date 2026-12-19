import { deskQuotations, parseDF } from "@/lib/desk";
import { madeFromText } from "@/lib/madeFrom";
import QuoteSetCard from "@/components/desk/QuoteSetCard";
import { askedNumber, quoteSets } from "@/lib/quoteNumber";
import { allQuoteVersions } from "@/lib/quoteVersions";
import DeskFilters from "@/components/desk/DeskFilters";
import { FolderHead, moreHref } from "@/components/desk/folder";
import Link from "@/components/NoPrefetchLink";
import { Btn, Empty, More, moneyShort, Pill, Row, short } from "@/components/desk/ui";

export const dynamic = "force-dynamic";

const STATUS: Record<string, [string, "green" | "amber" | "blue" | "grey" | "red"]> = {
  draft: ["Draft", "amber"], with_manager: ["With manager", "blue"], approved: ["Approved, not sent", "amber"], sent: ["Sent", "green"], superseded: ["Old version", "grey"], rejected: ["Rejected", "red"],
};
const noPrefix = (n: string) => n.replace(/^ARLLP\/[^/]+\/\d{4}-\d{2}\//, "");

export default async function QuotationsFolder({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const f = parseDF(sp);
  // a quotation number was searched: that number only, with the original and every revision
  if (askedNumber(f.q)) {
    const only = parseInt(sp.c ?? "", 10);
    const found = quoteSets(await allQuoteVersions(), f.q);
    const sets = Number.isFinite(only) && found.some((s) => s.client_id === only) ? found.filter((s) => s.client_id === only) : found;
    if (sets.length) return (
      <>
        <FolderHead f={f} folder="Quotations" actions={<><Btn href="/desk/quotations">All quotations</Btn></>} />
        <div className="space-y-4">{sets.map((s) => <QuoteSetCard key={s.key} set={s} />)}</div>
        {sets.length < found.length ? <div className="mt-3 text-[13.5px] text-stone-800">The same number is also used for {found.filter((s) => !sets.includes(s)).map((s, i) => <span key={s.key}>{i ? ", " : ""}<Link href={`/desk/quotations?q=${encodeURIComponent(s.short)}&c=${s.client_id}`} className="font-semibold text-red-700 underline">{s.client}</Link></span>)}.</div> : null}
      </>
    );
  }
  const all = await deskQuotations(f); const rows = all.slice(0, f.n);
  return (
    <>
      <FolderHead f={f} folder="Quotations" sub="Each quotation once, newest first, with its revisions inside. Search by company, number, roller or size."
        actions={<><Btn main href="/pick?for=quote">+ New quotation</Btn><Btn href="/quotes/upload">Upload one made outside</Btn></>} />
      <DeskFilters placeholder="Search quotations: company, number (e.g. M086), roller, size..." statusOpts={[["draft", "Not sent yet"], ["sent", "Sent"], ["revised", "Revised"]]} />
      <div className="space-y-2">
        {rows.length === 0 ? <Empty>No quotations match.</Empty> : null}
        {rows.map(({ top: r, older }) => {
          const [label, tone] = STATUS[r.status] ?? [r.status, "grey" as const];
          const canEdit = ["draft", "with_manager", "approved"].includes(r.status);
          return (
            <Row key={r.id} href={`/quotes/${r.id}`} title={r.company}
              sub={<>{r.rollers ?? "Roller"} · {r.work}</>}
              facts={<>Quotation {noPrefix(r.quote_no)}{r.revision > 0 ? ` · Revision ${r.revision}` : ""} · {short(r.d)}{r.value ? ` · ${moneyShort(r.value)}` : ""}{madeFromText(r.made_from) ? ` · ${madeFromText(r.made_from)}` : ""}</>}
              pill={<Pill tone={tone}>{label}</Pill>}
              actions={<><Btn href={`/quotes/${r.id}`}>Open</Btn>{canEdit ? <Btn href={`/enquiries/${r.enquiry_id}/quote?edit=${r.id}`}>Edit</Btn> : null}<Btn href={`/enquiries/${r.enquiry_id}/revise`}>Revise</Btn><Btn href={`/quotes/${r.id}/pdf`}>PDF</Btn></>}>
              {older.length ? (
                <details className="mt-2 border-t border-stone-200 pt-2 text-[13px]">
                  <summary className="cursor-pointer font-semibold text-stone-700">{older.length} earlier version{older.length > 1 ? "s" : ""} (revisions)</summary>
                  <div className="mt-1.5 space-y-1">
                    {older.map((o) => (
                      <div key={o.id} className="flex flex-wrap items-center gap-2 text-stone-700">
                        <Link href={`/quotes/${o.id}`} className="font-medium hover:text-red-700 hover:underline">Revision {o.revision}</Link>
                        <span>{short(o.d)}{o.value ? ` · ${moneyShort(o.value)}` : ""}</span>
                        <span className="text-stone-500">{(STATUS[o.status] ?? [o.status])[0]}</span>
                        <Link href={`/quotes/${o.id}/pdf`} className="text-stone-600 underline hover:text-red-700">PDF</Link>
                      </div>
                    ))}
                  </div>
                </details>
              ) : null}
            </Row>
          );
        })}
      </div>
      <More shown={all.length} limit={f.n} href={moreHref("/desk/quotations", sp, f.n + 50)} />
    </>
  );
}
