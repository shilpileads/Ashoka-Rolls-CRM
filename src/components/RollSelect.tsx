"use client";
import { useRouter } from "next/navigation";

/** One small drop-down: pick a roll name and the dashboard reloads showing only that roll. */
export default function RollSelect({ value, options }: { value: string; options: { label: string; href: string; v: string }[] }) {
  const router = useRouter();
  return (
    <select value={value} onChange={(e) => { const o = options.find((x) => x.v === e.target.value); if (o) router.push(o.href, { scroll: false }); }}
      className="rounded-full border border-stone-400 bg-white px-3 py-1 text-[12px] font-semibold text-stone-900">
      {options.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
    </select>
  );
}
