import Link from "@/components/NoPrefetchLink";
import LiveSearch from "@/components/LiveSearch";
import { query } from "@/lib/db";
import { fmtDate, money } from "@/components/ui";

export const BY = [
  { k: "enquiry", l: "Enquiry" }, { k: "company", l: "Company" }, { k: "number", l: "Quotation number" },
  { k: "date", l: "Date" }, { k: "roller", l: "Type of roller" }, { k: "work", l: "Type of work" },
] as const;

type Row = {
  id: number; enquiry_id: number; quote_no: string; revision: number; d: string; status: string; subtotal: number;
  client: string; client_id: number; in_tally: boolean; typ: string | null; jw: string | null; rollers: string | null; enq_no: string | null;
};
const TONE: Record<string, string> = { sent: "text-emerald-700", superseded: "text-stone-500", draft: "text-amber-800", with_manager: "text-sky-700", approved: "text-emerald-700", rejected: "text-red-700" };
const workOf = (r: Row) => (r.typ === "jobwork" ? `Jobwork${r.jw ? ` · ${r.jw}` : ""}` : r.typ === "new_roll" ? "New roll" : "Other");
const month = (d: string) => new Date(d + "T00:00:00").toLocaleDateString("en-GB", { month: "long", year: "numeric" });

/** Every quotation and revision as one list, grouped by company, number, month, roller type or work type. */
export default async function Grouped({ by, sp }: { by: string; sp: Record<string, string | undefined> }) {
  const p: unknown[] = [];
  const w = ["NOT q.is_test", "NOT cl.hidden", "e.duplicate_of IS NULL"];
  if (sp.who === "in") w.push("cl.in_tally"); else if (sp.who === "out") w.push("NOT cl.in_tally");
  if (/^[a-z_]+$/.test(sp.status ?? "")) { p.push(sp.status); w.push(`q.status = $${p.length}`); }
  if (/^[a-z_]+$/.test(sp.type ?? "")) { p.push(sp.type); w.push(`e.enquiry_type = $${p.length}`); }
  if (sp.roller) { p.push(sp.roller); w.push(`EXISTS (SELECT 1 FROM enquiry_rolls r WHERE r.enquiry_id=e.id AND r.roll_type = $${p.length})`); }
  if (sp.q) { p.push(`%${sp.q}%`); w.push(`(q.quote_no ILIKE $${p.length} OR name_match(cl.name, $${p.length}))`); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? "")) { p.push(sp.from); w.push(`q.quote_date >= $${p.length}::date`); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(sp.to ?? "")) { p.push(sp.to); w.push(`q.quote_date <= $${p.length}::date`); }
  const rows = await query<Row>(
    `SELECT q.id, q.enquiry_id, q.quote_no, q.revision, q.quote_date::text AS d, q.status, q.subtotal::float8 AS subtotal,
            cl.name AS client, cl.id AS client_id, cl.in_tally, e.enquiry_type AS typ, e.jobwork_types AS jw, e.enquiry_no AS enq_no,
            (SELECT string_agg(DISTINCT r.roll_type, ', ') FROM enquiry_rolls r WHERE r.enquiry_id=e.id AND r.roll_type IS NOT NULL) AS rollers
     FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients cl ON cl.id=e.client_id
     WHERE ${w.join(" AND ")} ORDER BY q.quote_date DESC, q.id DESC LIMIT 1500`, p);

  const keys = (r: Row): string[] =>
    by === "company" ? [r.client] : by === "number" ? [r.quote_no.replace(/\/M?\d+(?:-Q)?$/i, "") || r.quote_no] : by === "date" ? [month(r.d)]
    : by === "roller" ? (r.rollers ? r.rollers.split(", ") : ["Not stated"]) : [workOf(r)];
  const groups = new Map<string, Row[]>();
  for (const r of rows) for (const k of keys(r)) (groups.get(k) ?? groups.set(k, []).get(k)!).push(r);
  const list = [...groups.entries()];
  if (by === "company" || by === "roller" || by === "work") list.sort((a, b) => b[1].length - a[1].length);
  else if (by === "number") list.sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true }));

  const keep = (o: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...o })) if (v) u.set(k, v);
    return `/quotes?${u.toString()}`;
  };
  const pill = (on: boolean) => `rounded-lg border px-3 py-1.5 text-sm font-medium ${on ? "border-red-600 bg-red-600 text-white" : "border-stone-300 bg-white text-stone-800 hover:border-stone-500"}`;
  const th = "px-2 py-1.5 text-left text-[10px] font-semibold uppercase tracking-wide text-stone-600";

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        {[["", "All"], ["in", "Existing clients"], ["out", "New leads"]].map(([v, l]) => <Link key={v} href={keep({ who: v || undefined })} className={pill((sp.who ?? "") === v)}>{l}</Link>)}
        <span className="mx-1 h-5 border-l border-stone-300" />
        {[["", "Any work"], ["new_roll", "New roll"], ["jobwork", "Jobwork"]].map(([v, l]) => <Link key={v} href={keep({ type: v || undefined })} className={pill((sp.type ?? "") === v)}>{l}</Link>)}
        <span className="mx-1 h-5 border-l border-stone-300" />
        {[["", "Any status"], ["draft", "Draft"], ["sent", "Sent"], ["superseded", "Superseded"]].map(([v, l]) => <Link key={v} href={keep({ status: v || undefined })} className={pill((sp.status ?? "") === v)}>{l}</Link>)}
        <form action="/quotes" className="ml-auto flex gap-2">
          <input type="hidden" name="by" value={by} />
          {(["who", "type", "status", "roller"] as const).map((k) => sp[k] ? <input key={k} type="hidden" name={k} value={sp[k]} /> : null)}
          <LiveSearch name="q" defaultValue={sp.q ?? ""} placeholder="Quotation no. or company" className="w-56 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm" />
          <button className="rounded-lg bg-stone-900 px-3 py-1.5 text-sm text-white hover:bg-stone-700">Search</button>
        </form>
      </div>
      <div className="mb-2 text-sm text-stone-600">{rows.length} quotations · {list.length} groups{sp.roller ? ` · roller: ${sp.roller}` : ""}</div>
      <div className="space-y-3">
        {list.map(([k, rs]) => (
          <details key={k} open={list.length <= 12} className="rounded-xl border border-stone-300 bg-white">
            <summary className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm">
              <b className="text-stone-950">{k}</b><span className="text-stone-500">{rs.length}</span>
              <span className="ml-auto tabular-nums text-stone-700">{money(rs.filter((r) => r.status !== "superseded").reduce((a, r) => a + r.subtotal, 0))}</span>
            </summary>
            <table className="w-full text-[12px]">
              <thead><tr><th className={th}>Quotation</th><th className={th}>Date</th><th className={th}>Company</th><th className={th}>Work</th><th className={th}>Roller</th><th className={`${th} text-right`}>Value</th><th className={th}>Status</th></tr></thead>
              <tbody>
                {rs.map((r) => (
                  <tr key={r.id} className="border-t border-stone-100 hover:bg-stone-50">
                    <td className="px-2 py-1.5"><Link href={`/quotes/${r.id}`} className="font-semibold text-stone-950 hover:text-red-700">{r.quote_no}</Link>{r.revision > 0 && <span className="ml-1 text-stone-500">rev {r.revision}</span>}</td>
                    <td className="whitespace-nowrap px-2 py-1.5">{fmtDate(r.d)}</td>
                    <td className="px-2 py-1.5"><Link href={`/enquiries/${r.enquiry_id}`} className="hover:text-red-700">{r.client}</Link><span className={`ml-1.5 rounded px-1 text-[9px] font-bold ${r.in_tally ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}>{r.in_tally ? "CLIENT" : "LEAD"}</span></td>
                    <td className="px-2 py-1.5">{workOf(r)}</td>
                    <td className="px-2 py-1.5">{r.rollers ?? "—"}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{money(r.subtotal)}</td>
                    <td className={`px-2 py-1.5 font-semibold capitalize ${TONE[r.status] ?? ""}`}>{r.status.replace(/_/g, " ")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        ))}
        {list.length === 0 && <div className="p-8 text-center text-stone-400">No quotations match.</div>}
      </div>
    </>
  );
}
