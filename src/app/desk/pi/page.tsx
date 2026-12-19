import { deskPis, parseDF, type PiRow } from "@/lib/desk";
import DeskFilters from "@/components/desk/DeskFilters";
import { FolderHead, moreHref } from "@/components/desk/folder";
import Link from "@/components/NoPrefetchLink";
import OrderTable, { type OrderLine, type OrderRow } from "@/components/desk/OrderTable";
import { orderJourneyFor } from "@/lib/orderJourney";
import type { PiFields } from "@/lib/piTypes";
import { BTN_SM, Btn, BtnSm, Empty, More, moneyShort, Pill, short } from "@/components/desk/ui";

export const dynamic = "force-dynamic";
const WORK_NAME: Record<string, string> = { grinding: "Grinding", recoating: "Re-coating", repair: "Repair", new: "New roll" };
const parse = <T,>(v: unknown): T | null => { try { return v ? (JSON.parse(String(v)) as T) : null; } catch { return null; } };
const num = (v: unknown) => { const x = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : null; };

/** The roller lines of a PI as the list shows them: the roller as read or typed (else the printed text), its work, size, quantity and rate. */
function piLines(r: PiRow): OrderLine[] {
  const d = parse<Partial<PiFields>>(r.dj), pl = r.pl ?? [];
  const rolls = d?.lines && d.lines.length === pl.length && pl.length ? d.lines : null;
  if (!pl.length) return [{ work: r.work, roller: r.rollers ?? "", qty: null, rate: null }];
  return pl.map((l, i) => {
    const x = rolls?.[i];
    // a PI without its details kept: the roller and size are taken from the printed line ("Re-Coating of Size Press Roller With ... : Dia 945mm X 5660mm FL.")
    const text = (l.d ?? "").split("\n")[0], sz = /Dia\s*([\d.]+)\s*(?:mm)?\s*[xX×]\s*([\d.]+)/i.exec(text);
    const dia = num(x?.dia) ?? (sz ? num(sz[1]) : null), fl = num(x?.fl) ?? (sz ? num(sz[2]) : null);
    return { work: WORK_NAME[x?.work ?? ""] ?? r.work, roller: x?.roller || text.split(/\s+(?:With|Complete)\s/i)[0].slice(0, 90), size: dia && fl ? `${dia} × ${fl} mm` : undefined, qty: l.q, rate: l.p };
  });
}

export default async function PiFolder({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams; const f = parseDF(sp);
  const all = await deskPis(f); const rows = all.slice(0, f.n);
  const journey = await orderJourneyFor(rows.map((g) => g.top.enquiry_id));
  const table: OrderRow[] = rows.map(({ top: r, older, note }) => {
    const lines = piLines(r);
    const d = parse<Partial<PiFields>>(r.dj);
    const priced = lines.filter((l) => l.qty != null && l.rate != null);
    const sum = priced.length ? priced.reduce((t, l) => t + (l.qty as number) * (l.rate as number), 0) : null;
    const basic = d?.basic ?? sum ?? (r.amount != null && r.gst != null ? r.amount / (1 + r.gst / 100) : null);
    return {
      key: r.id, date: r.d, number: r.pi_no, numberHref: `/pi/${r.id}`, numberNote: (r.rev ?? 0) > 0 ? `Revision ${r.rev}` : undefined, company: { id: r.client_id, name: r.company },
      pills: <>{r.same_no ? <Pill tone="amber">Same number: {r.same_no}</Pill> : null}{[r, ...older].some((x) => (x.adv ?? 0) > 0) ? <Pill tone="green">Advance received</Pill> : r.sent_on ? <Pill tone="blue">Sent</Pill> : <Pill tone="amber">Not sent yet</Pill>}</>,
      lines, basic, gross: r.amount, cur: r.currency,
      journey: journey.get(r.enquiry_id) ?? { enquiry: { id: r.enquiry_id, label: r.rollers ?? r.work, date: null }, quote: null, po: null, pi: null, challan: null, invoice: null },
      actions: <><BtnSm href={`/pi/${r.id}`}>Open</BtnSm><a href={`/api/doc/pi/${r.id}?dl=1`} download title="Download the PI as a PDF" className={BTN_SM}>Download</a><BtnSm href={`/pi/new?enquiry=${r.enquiry_id}&edit=${r.id}`}>Edit</BtnSm><BtnSm href={`/pi/new?enquiry=${r.enquiry_id}&revise=${r.id}`} title="Keep this PI as it is and save a corrected copy as the next revision">Revise</BtnSm><BtnSm href={`/pi/${r.id}?draft=1#mail`} title="Draft the mail that sends this PI to the client">Mail client</BtnSm></>,
      below: older.length ? (
        <div className="text-[13px]">
          <div className="mb-1 text-stone-800"><b>What changed:</b> {note} <Link href={`/pi/${r.id}/changes`} className="ml-1 font-semibold text-red-700 underline">see it</Link></div>
          <details>
            <summary className="cursor-pointer font-semibold text-stone-700">{older.length} earlier version{older.length > 1 ? "s" : ""} (revisions)</summary>
            <div className="mt-1.5 space-y-1">
              {older.map((o) => (
                <div key={o.id} className="flex flex-wrap items-center gap-2 text-stone-700">
                  <Link href={`/pi/${o.id}`} className="font-medium hover:text-red-700 hover:underline">{(o.rev ?? 0) > 0 ? `Revision ${o.rev}` : "Original"}</Link>
                  <span>{short(o.d)}{o.amount ? ` · ${moneyShort(o.amount)}` : ""}</span>
                  <span className="text-stone-500">{o.sent_on ? "Sent" : "Not sent"}</span>
                  <a href={`/api/doc/pi/${o.id}`} target="_blank" rel="noreferrer" className="text-stone-600 underline hover:text-red-700">PDF</a>
                </div>
              ))}
            </div>
          </details>
        </div>
      ) : undefined,
    };
  });
  return (
    <>
      <FolderHead f={f} folder="Proforma invoices (PI)" sub="Each PI once, newest first, with its revisions inside."
        actions={<><Btn main href="/desk/pi/new?mode=make">+ Make a PI</Btn><Btn href="/desk/pi/new?mode=upload">Upload a PI made outside</Btn></>} />
      <DeskFilters placeholder="Search PIs: company, PI number, PO number, roller, amount, or a date (7 dec, last week)" noDate />
      {rows.length === 0 ? <Empty>No PIs match.</Empty> : <OrderTable kind="PI" rows={table} />}
      <More shown={all.length} limit={f.n} href={moreHref("/desk/pi", sp, f.n + 50)} />
    </>
  );
}
