import Link from "@/components/NoPrefetchLink";
import type { ReactNode } from "react";
import { fmtDate } from "@/components/ui";

/** Home › Companies › X › Quotations: always one click back. */
export function Crumbs({ items }: { items: { label: string; href?: string }[] }) {
  return (
    <nav className="mb-3 flex flex-wrap items-center gap-1.5 text-[13px] text-stone-600">
      {items.map((it, k) => (
        <span key={k} className="flex items-center gap-1.5">
          {k > 0 ? <span className="text-stone-400">›</span> : null}
          {it.href ? <Link href={it.href} className="font-medium hover:text-red-700 hover:underline">{it.label}</Link> : <span className="font-semibold text-stone-900">{it.label}</span>}
        </span>
      ))}
    </nav>
  );
}

export const TILE = "group flex min-h-[7rem] flex-col justify-between rounded-2xl border border-stone-300 bg-white p-4 shadow-[0_1px_2px_rgba(28,25,23,0.06)] transition hover:border-red-400 hover:shadow-md";
export function Tile({ href, title, hint, count, icon }: { href: string; title: string; hint?: string; count?: number | string; icon?: string }) {
  return (
    <Link href={href} className={TILE}>
      <div className="flex items-start justify-between gap-2">
        {count !== undefined ? <span className="rounded-full bg-stone-100 px-2.5 py-0.5 text-[13px] font-bold tabular-nums text-stone-800">{count}</span> : null}
      </div>
      <div>
        <div className="text-[17px] font-semibold text-stone-900 group-hover:text-red-700">{title}</div>
        {hint ? <div className="text-[12.5px] text-stone-600">{hint}</div> : null}
      </div>
    </Link>
  );
}

const PILL: Record<string, string> = {
  green: "bg-emerald-100 text-emerald-900", amber: "bg-amber-100 text-amber-900", blue: "bg-sky-100 text-sky-900", grey: "bg-stone-200 text-stone-700", red: "bg-red-100 text-red-800",
};
export function Pill({ tone = "grey", children }: { tone?: keyof typeof PILL; children: ReactNode }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${PILL[tone]}`}>{children}</span>;
}

export const BTN = "rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-[13px] font-semibold text-stone-800 hover:border-red-400 hover:text-red-700";
export const BTN_MAIN = "rounded-lg bg-red-600 px-3.5 py-1.5 text-[13px] font-semibold text-white hover:bg-red-700";
export function Btn({ href, children, main }: { href: string; children: ReactNode; main?: boolean }) {
  return <Link href={href} className={main ? BTN_MAIN : BTN}>{children}</Link>;
}
/** The small button for the end of a table row: one line, never wraps, so a row of them sits side by side. */
export const BTN_SM = "whitespace-nowrap rounded-md border border-stone-300 bg-white px-2.5 py-1 text-[12.5px] font-semibold text-stone-800 hover:border-red-400 hover:text-red-700";
export function BtnSm({ href, children, title }: { href: string; children: ReactNode; title?: string }) {
  return <Link href={href} title={title} className={BTN_SM}>{children}</Link>;
}

/** One item in a folder: what it is on the first line, the facts under it, the few buttons on the right. */
export function Row({ href, title, sub, facts, pill, actions, fresh, children }: { href: string; title: ReactNode; sub?: ReactNode; facts?: ReactNode; pill?: ReactNode; actions?: ReactNode; fresh?: boolean; children?: ReactNode }) {
  return (
    <div className={`rounded-xl border bg-white px-4 py-3 shadow-[0_1px_2px_rgba(28,25,23,0.05)] ${fresh ? "border-red-300" : "border-stone-300"}`}>
      <div className="flex flex-wrap items-center gap-3">
        <Link href={href} className="min-w-[14rem] flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[15.5px] font-semibold text-stone-900 hover:text-red-700">{title}</span>
            {fresh ? <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10.5px] font-bold uppercase tracking-wide text-white">New</span> : null}
            {pill}
          </div>
          {sub ? <div className="mt-0.5 text-[13.5px] text-stone-800">{sub}</div> : null}
          {facts ? <div className="mt-0.5 text-[12.5px] text-stone-600">{facts}</div> : null}
        </Link>
        <div className="flex flex-wrap items-center gap-1.5">{actions}</div>
      </div>
      {children}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-xl border border-dashed border-stone-300 bg-white px-4 py-8 text-center text-[14px] text-stone-600">{children}</div>;
}

export function More({ shown, limit, href }: { shown: number; limit: number; href: string }) {
  if (shown <= limit) return null;
  return <div className="mt-3 text-center"><Link href={href} scroll={false} className={BTN}>Show more</Link></div>;
}

export const short = (d: string | null | undefined) => (d ? fmtDate(d) : "");
export const moneyShort = (v: number | null | undefined) => (v == null ? "" : "₹ " + Math.round(v).toLocaleString("en-IN"));
