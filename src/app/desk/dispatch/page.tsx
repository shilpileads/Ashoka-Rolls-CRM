import { parseDF } from "@/lib/desk";
import { deskDispatch } from "@/lib/deskMore";
import DeskFilters from "@/components/desk/DeskFilters";
import { FolderHead, moreHref } from "@/components/desk/folder";
import { Btn, Empty, More, Row, short } from "@/components/desk/ui";

export const dynamic = "force-dynamic";

export default async function DispatchFolder({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const f = parseDF(sp);
  const all = await deskDispatch(f); const rows = all.slice(0, f.n);
  return (
    <>
      <FolderHead f={f} folder="Dispatch" sub="Rollers sent back to clients (outgoing challans), newest first." actions={<Btn href="/jobwork/dispatch">Make a dispatch</Btn>} />
      <DeskFilters placeholder="Search dispatch: company, challan number, invoice number..." noWork />
      <div className="space-y-2">
        {rows.length === 0 ? <Empty>No dispatches match.</Empty> : null}
        {rows.map((r) => (
          <Row key={r.id} href={`/jobwork/${r.client_id}`} title={r.company} sub={`Challan ${r.challan ?? "(no number)"} · ${r.n} roller line${r.n === 1 ? "" : "s"}`}
            facts={<>{short(r.d)}{r.invoice_no ? ` · invoice ${r.invoice_no}` : ""}{r.remarks ? ` · ${r.remarks}` : ""}</>}
            actions={<Btn href={`/jobwork/${r.client_id}`}>Open</Btn>} />
        ))}
      </div>
      <More shown={all.length} limit={f.n} href={moreHref("/desk/dispatch", sp, f.n + 50)} />
    </>
  );
}
