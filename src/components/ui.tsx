import Link from "@/components/NoPrefetchLink";
import { stageMeta } from "@/lib/stages";

export function StageBadge({ stage }: { stage: string }) {
  const m = stageMeta(stage);
  return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${m.color}`}>{m.label}</span>;
}

export function Card({ title, right, children, className = "" }: { title?: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-stone-200/80 bg-white p-4 shadow-[0_1px_3px_rgba(28,25,23,0.06)] ${className}`}>
      {(title || right) && (
        <div className="mb-3 flex items-center justify-between gap-3 border-b border-stone-100 pb-2">
          <h2 className="text-[13px] font-semibold tracking-tight text-stone-800">{title}</h2>
          {right}
        </div>
      )}
      {children}
    </section>
  );
}

export function Kpi({ label, value, hint, tone = "", href }: { label: string; value: React.ReactNode; hint?: string; tone?: string; href?: string }) {
  const body = (
    <>
      <div className="text-[11px] font-medium uppercase tracking-wide text-stone-500">{label}</div>
      <div className={`mt-0.5 text-xl font-semibold ${tone}`}>{value}</div>
      {hint && <div className="mt-0.5 text-xs text-stone-500">{hint}</div>}
      {href && <div className="mt-1 text-[11px] font-medium text-red-700">View list &rarr;</div>}
    </>
  );
  const cls = "block rounded-2xl border border-stone-200/80 bg-white p-3 shadow-[0_1px_3px_rgba(28,25,23,0.06)]";
  return href ? <Link href={href} className={cls + " transition hover:border-red-300 hover:shadow-md"}>{body}</Link> : <div className={cls}>{body}</div>;
}

export function PageHead({ title, sub, right }: { title: string; sub?: string; right?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-stone-900">{title}</h1>
        {sub && <p className="mt-0.5 text-sm text-stone-500">{sub}</p>}
      </div>
      {right}
    </div>
  );
}

export function Bar({ value, max, color = "bg-red-600" }: { value: number; max: number; color?: string }) {
  const w = max > 0 ? Math.max(2, (value / max) * 100) : 0;
  return (
    <div className="h-2 w-full rounded-full bg-stone-100">
      <div className={`h-2 rounded-full ${color}`} style={{ width: `${value > 0 ? w : 0}%` }} />
    </div>
  );
}

export const inputCls = "w-full rounded-md border border-stone-300 bg-white px-2.5 py-1.5 text-sm focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500";
export const btnCls = "rounded-md bg-red-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-red-700";
export const btnGhost = "rounded-md border border-stone-300 bg-white px-3.5 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-50";

export function Field({ label, children, className = "" }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={`block text-xs font-medium text-stone-600 ${className}`}>
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  );
}

export const money = (v: number | null | undefined) =>
  v === null || v === undefined ? "—" : "₹ " + Math.round(v).toLocaleString("en-IN");

export const fmtDate = (d: string | null | undefined) => {
  if (!d) return "—";
  const dt = new Date(d.length === 10 ? d + "T00:00:00" : d);
  return dt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
};

/** Big section divider: red marker, bold title, rule line, optional hint on the right. */
export function SectionHead({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mb-3 mt-7 flex items-center gap-3 first:mt-0">
      <span className="h-5 w-1.5 rounded-full bg-red-600" />
      <h2 className="text-base font-bold tracking-tight text-stone-900">{title}</h2>
      <span className="h-px flex-1 bg-stone-300" />
      {hint && <span className="text-xs text-stone-500">{hint}</span>}
    </div>
  );
}
