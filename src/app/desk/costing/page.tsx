import { deskCostings, parseDF } from "@/lib/desk";
import DeskFilters from "@/components/desk/DeskFilters";
import { FolderHead, moreHref } from "@/components/desk/folder";
import { Btn, Empty, More, moneyShort, Pill, Row, short } from "@/components/desk/ui";

export const dynamic = "force-dynamic";

export default async function CostingFolder({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const f = parseDF(sp);
  const all = await deskCostings(f); const rows = all.slice(0, f.n);
  return (
    <>
      <FolderHead f={f} folder="Costing sheets" sub="Every costing sheet, newest first. Open one to see or change it."
        actions={<><Btn main href="/costing/pick?type=new_roll">+ New roller costing</Btn><Btn href="/costing/pick?type=job_work">+ Job work costing</Btn></>} />
      <DeskFilters placeholder="Search costing sheets: company, roller, size..." statusOpts={[["approved", "Approved"], ["draft", "Not approved yet"]]} />
      <div className="space-y-2">
        {rows.length === 0 ? <Empty>No costing sheets match.</Empty> : null}
        {rows.map((r) => (
          <Row key={r.id} href={`/enquiries/${r.enquiry_id}/costing${r.roll_id ? `?roll=${r.roll_id}` : ""}`}
            title={r.company} sub={<>{r.roller ?? "Roller"}{r.size ? ` ${r.size}` : ""} · {r.work}</>}
            facts={<>Updated {short(r.u)}{r.total != null ? ` · ${moneyShort(r.total)} for one roller` : ""}</>}
            pill={r.status === "approved" ? <Pill tone="green">Approved{r.approved_by ? ` by ${r.approved_by}` : ""}</Pill> : <Pill tone="amber">Not approved yet</Pill>}
            actions={<><Btn href={`/enquiries/${r.enquiry_id}/costing${r.roll_id ? `?roll=${r.roll_id}` : ""}`}>Open</Btn><Btn href={`/enquiries/${r.enquiry_id}/quote`}>Make quotation</Btn></>} />
        ))}
      </div>
      <More shown={all.length} limit={f.n} href={moreHref("/desk/costing", sp, f.n + 50)} />
    </>
  );
}
