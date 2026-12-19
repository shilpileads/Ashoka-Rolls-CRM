import { parseDF } from "@/lib/desk";
import { deskPayments } from "@/lib/deskMore";
import DeskFilters from "@/components/desk/DeskFilters";
import { FolderHead, moreHref } from "@/components/desk/folder";
import { Btn, Empty, More, moneyShort, Pill, Row, short } from "@/components/desk/ui";

export const dynamic = "force-dynamic";

export default async function PaymentsFolder({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const f = parseDF(sp);
  const all = await deskPayments(f); const rows = all.slice(0, f.n);
  return (
    <>
      <FolderHead f={f} folder="Payments and advances" sub="Every payment received, newest first. Record a new one from the enquiry (the Record word in the company's step-by-step table)." />
      <DeskFilters placeholder="Search payments: company, reference, roller..." statusOpts={[["advance", "Advance payments"], ["other", "Other payments"]]} />
      <div className="space-y-2">
        {rows.length === 0 ? <Empty>No payments match.</Empty> : null}
        {rows.map((r) => (
          <Row key={r.id} href={`/enquiries/${r.enquiry_id}#pay-form`} title={`${moneyShort(r.amount)} · ${r.company}`} sub={<>{r.rollers ?? "Roller"} · {r.work}</>}
            facts={<>{short(r.paid_on)}{r.mode ? ` · ${r.mode}` : ""}{r.reference ? ` · ${r.reference}` : ""}</>}
            pill={/^advance/i.test(r.reference ?? "") ? <Pill tone="blue">Advance</Pill> : <Pill tone="green">Payment</Pill>}
            actions={<Btn href={`/enquiries/${r.enquiry_id}#pay-form`}>Edit</Btn>} />
        ))}
      </div>
      <More shown={all.length} limit={f.n} href={moreHref("/desk/payments", sp, f.n + 50)} />
    </>
  );
}
