import Link from "@/components/NoPrefetchLink";
import { query } from "@/lib/db";

/** The orders at a glance: active (received, not yet dispatched) and dispatched, split into New roll and Job work. All companies, or one company. Each number opens the PO list already filtered. */
export default async function OrdersStrip({ clientId = null, list = false, work }: { clientId?: number | null; list?: boolean; work?: "new" | "job" }) {
  const rows = await query<{ nr: boolean; st: string; n: number; v: number }>(
    `SELECT (e.enquiry_type='new_roll') AS nr, o.order_status AS st, count(*)::int AS n, COALESCE(sum(o.value),0)::float8 AS v
       FROM purchase_orders o JOIN enquiries e ON e.id=o.enquiry_id JOIN clients c ON c.id=e.client_id
      WHERE e.duplicate_of IS NULL AND e.binned_at IS NULL AND NOT c.hidden AND o.order_status IN ('active','dispatched') AND ($1::int IS NULL OR e.client_id=$1)
      GROUP BY 1,2`, [clientId]);
  const get = (nr: boolean, st: string) => rows.find((r) => r.nr === nr && r.st === st) ?? { n: 0, v: 0 };
  const href = (st: string, work: string) => { const p = new URLSearchParams(); if (clientId != null) p.set("company", String(clientId)); p.set("st", st); p.set("work", work); return `/desk/po?${p.toString()}`; };
  const money = (v: number) => (v >= 1e7 ? `₹${(v / 1e7).toFixed(2)} Cr` : v >= 1e5 ? `₹${(v / 1e5).toFixed(1)} L` : v > 0 ? `₹${Math.round(v).toLocaleString("en-IN")}` : "");
  const recent = list && clientId != null ? await query<{ id: number; po_no: string | null; d: string | null; st: string; nr: boolean; value: number | null; rollers: string | null }>(
    `SELECT o.id, o.po_no, o.po_date::text AS d, o.order_status AS st, (e.enquiry_type='new_roll') AS nr, o.value::float8 AS value,
            (SELECT string_agg(DISTINCT NULLIF(l.roller,''), ', ') FROM po_lines l WHERE l.po_id=o.id) AS rollers
       FROM purchase_orders o JOIN enquiries e ON e.id=o.enquiry_id
      WHERE e.duplicate_of IS NULL AND e.binned_at IS NULL AND e.client_id=$1 AND ($2::text IS NULL OR (e.enquiry_type='new_roll') = ($2='new')) ORDER BY o.po_date DESC NULLS LAST, o.id DESC LIMIT 12`, [clientId, work ?? null]) : [];
  const tile = (title: string, work: "new" | "job", nr: boolean) => {
    const a = get(nr, "active"), d = get(nr, "dispatched");
    return (
      <div className="min-w-[15rem] flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2">
        <div className="text-[11px] font-extrabold uppercase tracking-wide text-stone-950">{title}</div>
        <div className="mt-1 flex items-baseline gap-5">
          <Link href={href("active", work)} className="group">
            <span className="text-2xl font-semibold tabular-nums text-amber-800 group-hover:text-red-700">{a.n}</span> <span className="text-[12px] font-semibold text-stone-900">active</span>
            {a.v > 0 ? <span className="ml-1 text-[11px] text-stone-600">{money(a.v)}</span> : null}
          </Link>
          <Link href={href("dispatched", work)} className="group">
            <span className="text-2xl font-semibold tabular-nums text-emerald-800 group-hover:text-red-700">{d.n}</span> <span className="text-[12px] font-semibold text-stone-900">dispatched</span>
          </Link>
        </div>
      </div>
    );
  };
  return (
    <div className="mb-3 rounded-xl border border-stone-300 bg-stone-50 px-3 py-2.5">
      <div className="mb-1.5 flex items-center gap-3">
        <span className="text-[13px] font-bold text-stone-950">Orders{clientId != null ? " of this company" : ""}</span>
        <Link href={clientId != null ? `/desk/po?company=${clientId}` : "/desk/po"} className="text-[12px] font-semibold text-stone-700 underline hover:text-red-700">see all POs</Link>
      </div>
      <div className="flex flex-wrap gap-2.5">{work !== "job" ? tile("New roll orders", "new", true) : null}{work !== "new" ? tile("Job work orders", "job", false) : null}</div>
      {recent.length > 0 ? (
        <div className="mt-2 divide-y divide-stone-200 rounded-lg border border-stone-200 bg-white text-[13px]">
          {recent.map((r) => (
            <Link key={r.id} href={`/po/${r.id}`} className="grid grid-cols-[5.5rem_minmax(0,1fr)_6.5rem_6rem_7rem] items-center gap-2 px-3 py-1.5 hover:bg-stone-50">
              <span>{r.d ? new Date(r.d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "—"}</span>
              <span className="min-w-0 truncate"><b>{r.po_no ?? "no number"}</b> <span className="text-stone-600">{r.rollers ?? ""}</span></span>
              <span className="font-semibold">{r.nr ? "New roll" : "Job work"}</span>
              <span className={`w-fit rounded px-1.5 py-0.5 text-[11px] font-semibold ${r.st === "dispatched" ? "bg-emerald-100 text-emerald-900" : r.st === "active" ? "bg-amber-100 text-amber-900" : "bg-stone-100 text-stone-700"}`}>{r.st === "dispatched" ? "Dispatched" : r.st === "active" ? "Active order" : "Order"}</span>
              <span className="text-right tabular-nums">{r.value ? `₹${Math.round(r.value).toLocaleString("en-IN")}` : "—"}</span>
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}
