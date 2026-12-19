import { deskEnquiries, parseDF, STAGE_LABEL } from "@/lib/desk";
import DeskFilters from "@/components/desk/DeskFilters";
import { FolderHead, moreHref } from "@/components/desk/folder";
import { Btn, Empty, More, Pill, Row, short } from "@/components/desk/ui";

export const dynamic = "force-dynamic";

export default async function EnquiriesFolder({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const f = parseDF(sp);
  const all = await deskEnquiries(f); const rows = all.slice(0, f.n);
  return (
    <>
      <FolderHead f={f} folder="Enquiries" sub="Newest first. Type a company, roller, size, work type or a quotation / PI number."
        actions={<><Btn main href="/quotedesk">+ New enquiry</Btn><Btn href="/desk/pi/new">Make from a PI</Btn><Btn href="/quotes/upload">Make from a quotation</Btn></>} />
      <DeskFilters placeholder="Search enquiries: company, roller, size, quotation no..." />
      <div className="space-y-2">
        {rows.length === 0 ? <Empty>No enquiries match. Clear the search or the dates above.</Empty> : null}
        {rows.map((r) => {
          const piFirst = r.nq === 0 && r.npi > 0;
          return (
            <Row key={r.id} href={`/enquiries/${r.id}`} fresh={r.fresh}
              title={r.company} sub={<>{r.rollers ?? "Roller not read yet"} · {r.work}</>}
              facts={<>{short(r.d)}{r.qno ? ` · Quotation ${r.qno.replace(/^ARLLP\/[^/]+\/\d{4}-\d{2}\//, "")}` : ""}{r.ncost ? ` · ${r.ncost} costing` : ""}{r.npi ? ` · ${r.npi} PI` : ""}</>}
              pill={piFirst ? <Pill tone="blue">PI first · no quotation</Pill> : <Pill tone={r.stage === "lost" ? "red" : r.stage === "enquiry" ? "amber" : "green"}>{STAGE_LABEL[r.stage] ?? r.stage}</Pill>}
              actions={<><Btn href={`/enquiries/${r.id}`}>Open</Btn><Btn href={`/enquiries/${r.id}/costing`}>Costing</Btn><Btn href={r.nq ? `/enquiries/${r.id}/revise` : `/enquiries/${r.id}/quote`}>{r.nq ? "Revise quotation" : "Make quotation"}</Btn></>} />
          );
        })}
      </div>
      <More shown={all.length} limit={f.n} href={moreHref("/desk/enquiries", sp, f.n + 50)} />
    </>
  );
}
