import { parseDF } from "@/lib/desk";
import Link from "@/components/NoPrefetchLink";
import { deskPos, poCounts } from "@/lib/deskMore";
import DeskFilters from "@/components/desk/DeskFilters";
import { FolderHead, moreHref } from "@/components/desk/folder";
import OrderTable, { type OrderLine, type OrderRow } from "@/components/desk/OrderTable";
import { orderJourneyFor } from "@/lib/orderJourney";
import { docHref } from "@/lib/files";
import { BTN_SM, Btn, BtnSm, Empty, More, short } from "@/components/desk/ui";

export const dynamic = "force-dynamic";

/** The purchase orders as a table, laid out like the PI folder: date, number, company, work, roller, qty, rate, amounts, the journey, the buttons. */
export default async function PoFolder({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const f = parseDF(sp);
  const st = sp.st === "active" || sp.st === "dispatched" ? sp.st : "";
  const [all, counts] = await Promise.all([deskPos(f, st), poCounts(f.company ?? null)]); const rows = all.slice(0, f.n);
  const tab = (v: string) => { const p = new URLSearchParams(); if (f.company != null) p.set("company", String(f.company)); if (v) p.set("st", v); const q = p.toString(); return q ? `/desk/po?${q}` : "/desk/po"; };
  const journey = await orderJourneyFor(rows.map((r) => r.enquiry_id));
  const back = encodeURIComponent(f.company != null ? `/desk/po?company=${f.company}` : "/desk/po");
  const table: OrderRow[] = rows.map((r) => {
    const lines: OrderLine[] = (r.lines ?? []).map((l) => ({ work: l.w ?? "", roller: l.r ?? "", size: l.d && l.f ? `${l.d} × ${l.f} mm` : undefined, qty: l.q, rate: l.p }));
    const priced = lines.filter((l) => l.qty != null && l.rate != null);
    const file = docHref(r.pdf_url);
    const edit = `/po/new?enquiry=${r.enquiry_id}&edit=${r.id}&back=${back}`;
    return {
      key: r.id, pills: r.order_status === "active" ? <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-semibold text-amber-900">Active order</span> : r.order_status === "dispatched" ? <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-900">Dispatched</span> : null, date: r.po_date, dateNote: r.added ? `uploaded ${short(r.added)}` : undefined, number: r.po_no, numberHref: `/po/${r.id}`, company: { id: r.client_id, name: r.company },
      lines: lines.length ? lines : [{ work: r.work, roller: r.rollers ?? "", qty: null, rate: null }],
      basic: priced.length ? priced.reduce((t, l) => t + (l.qty as number) * (l.rate as number), 0) : null, gross: r.value,
      journey: journey.get(r.enquiry_id) ?? { enquiry: { id: r.enquiry_id, label: r.rollers ?? r.work, date: r.enq_date }, quote: null, po: null, pi: null, challan: null, invoice: null },
      actions: <><BtnSm href={`/po/${r.id}`}>Open</BtnSm>{file ? <a href={file} target="_blank" className={BTN_SM}>PO file</a> : null}<BtnSm href={edit}>Edit</BtnSm></>,
    };
  });
  return (
    <>
      <FolderHead f={f} folder="Purchase orders (PO)" sub="Every PO received from a client, the most recently uploaded first." actions={<Btn href={`/po/new?back=${back}`}>Upload a PO</Btn>} />
      <div className="mb-2 flex flex-wrap gap-2">
        {([["", "All POs", counts.total], ["active", "Active orders", counts.active], ["dispatched", "Dispatched", counts.dispatched]] as const).map(([v, label, n]) => (
          <Link key={label} href={tab(v)} className={`rounded-md border px-3 py-1.5 text-sm font-semibold ${st === v ? "border-red-600 bg-red-600 text-white" : "border-stone-300 bg-white text-stone-800 hover:border-red-400"}`}>{label} <span className="tabular-nums">({n})</span></Link>
        ))}
      </div>
      <DeskFilters placeholder="Search POs: company, PO number, roller, amount, or a date (7 dec, last week)" noDate />
      {rows.length === 0 ? <Empty>No POs match.</Empty> : <OrderTable kind="PO" rows={table} />}
      <More shown={all.length} limit={f.n} href={moreHref("/desk/po", sp, f.n + 50)} />
    </>
  );
}
