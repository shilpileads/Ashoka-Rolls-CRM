import { deskInvoices, parseDF } from "@/lib/desk";
import DeskFilters from "@/components/desk/DeskFilters";
import { FolderHead, moreHref } from "@/components/desk/folder";
import { Btn, Empty, More, moneyShort, Pill, Row, short } from "@/components/desk/ui";

export const dynamic = "force-dynamic";

export default async function InvoicesFolder({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const f = parseDF(sp);
  const all = await deskInvoices(f); const rows = all.slice(0, f.n);
  return (
    <>
      <FolderHead f={f} folder="Tax invoices (TI)" sub="Every tax invoice, newest first."
        actions={<><Btn main href="/pick?for=invoice">+ Make a tax invoice</Btn></>} />
      <DeskFilters placeholder="Search tax invoices: company, invoice number, roller..." />
      <div className="space-y-2">
        {rows.length === 0 ? <Empty>No tax invoices match.</Empty> : null}
        {rows.map((r) => (
          <Row key={r.id} href={`/invoices/${r.id}`} title={r.company}
            sub={<>{r.rollers ?? "Roller"} · {r.work}</>}
            facts={<>Invoice {r.invoice_no ?? "(no number)"} · {short(r.d)}{r.amount ? ` · ${moneyShort(r.amount)}` : ""}</>}
            pill={r.settled ? <Pill tone="green">Paid</Pill> : <Pill tone="amber">Payment due</Pill>}
            actions={<><Btn href={`/invoices/${r.id}`}>Open</Btn><Btn href={`/enquiries/${r.enquiry_id}`}>Enquiry</Btn></>} />
        ))}
      </div>
      <More shown={all.length} limit={f.n} href={moreHref("/desk/invoices", sp, f.n + 50)} />
    </>
  );
}
