import { parseDF } from "@/lib/desk";
import { deskBalance } from "@/lib/deskMore";
import DeskFilters from "@/components/desk/DeskFilters";
import { FolderHead, moreHref } from "@/components/desk/folder";
import { Btn, Empty, More, moneyShort, Pill, Row, short } from "@/components/desk/ui";

export const dynamic = "force-dynamic";

export default async function BalanceFolder({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const f = parseDF(sp);
  const all = await deskBalance(f); const rows = all.slice(0, f.n);
  const total = rows.reduce((a, r) => a + r.due, 0);
  return (
    <>
      <FolderHead f={f} folder="Balance to collect and reminders" sub={`Tax invoices not paid in full, oldest first${rows.length ? `: ${moneyShort(total)} across ${rows.length}${all.length > f.n ? "+" : ""} invoice${rows.length === 1 ? "" : "s"}` : ""}.`} />
      <DeskFilters placeholder="Search by company, invoice number, roller..." />
      <div className="space-y-2">
        {rows.length === 0 ? <Empty>Nothing is waiting to be collected.</Empty> : null}
        {rows.map((r) => (
          <Row key={r.id} href={`/invoices/${r.id}`} title={`${moneyShort(r.due)} due · ${r.company}`} sub={r.rollers ?? "Roller"}
            facts={<>Invoice {r.invoice_no ?? "(no number)"} · {short(r.d)}{r.amount ? ` · ${moneyShort(r.amount)} billed` : ""}{r.last_paid ? ` · last paid ${short(r.last_paid)}` : ""}</>}
            pill={r.last_reminder ? <Pill tone="blue">Reminder sent {short(r.last_reminder)}</Pill> : <Pill tone="amber">No reminder yet</Pill>}
            actions={<><Btn href={`/enquiries/${r.enquiry_id}#pay-form`}>Record</Btn><Btn href={`/invoices/${r.id}`}>Open invoice</Btn></>} />
        ))}
      </div>
      <More shown={all.length} limit={f.n} href={moreHref("/desk/balance", sp, f.n + 50)} />
    </>
  );
}
