"use client";
import { useSearchParams } from "next/navigation";
import Link from "@/components/NoPrefetchLink";

export interface MenuOpt { label: string; n: number; href: string; on: boolean; tone?: string }

/** One filter as a small drop-down; closes itself after a choice. */
export default function FilterMenu({ label, opts, compact = false }: { label: string; opts: MenuOpt[]; compact?: boolean }) {
  const sp = useSearchParams();
  const chosen = opts.filter((o) => o.on).map((o) => o.label);
  return (
    <details key={sp.toString()} className="relative">
      <summary className={`cursor-pointer list-none border font-semibold normal-case tracking-normal ${compact ? "rounded-md px-1.5 py-0.5 text-[10.5px]" : "rounded-lg px-3 py-1.5 text-[13px]"} ${chosen.length ? "border-red-500 bg-red-50 text-red-800" : "border-stone-300 bg-white text-stone-900 hover:border-stone-600"}`}>
        {chosen.length ? chosen.join(", ") : label} <span className="text-[10px] text-stone-500">▾</span>
      </summary>
      <div className={`absolute z-30 ${compact ? "left-0" : "right-0"} mt-1 min-w-[12rem] rounded-lg border border-stone-300 bg-white p-1 text-left shadow-lg`}>
        {opts.map((o) => (
          <Link key={o.label} href={o.href} scroll={false}
            className={`flex items-center justify-between gap-4 rounded-md px-3 py-1.5 text-[13px] hover:bg-stone-100 ${o.on ? "bg-red-50 font-semibold text-red-800" : "text-stone-900"} ${o.tone ?? ""}`}>
            <span>{o.label}</span><b className="tabular-nums">{o.n}</b>
          </Link>
        ))}
      </div>
    </details>
  );
}
