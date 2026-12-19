"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";

/** Type a roller (its name, coating, drawing, or a size such as 630x2900) and press Enter: the tracker shows only the enquiries with that roller. Empty + Enter clears it. */
export default function RollerSearch({ big = false }: { big?: boolean }) {
  const router = useRouter();
  const sp = useSearchParams();
  const [, start] = useTransition();
  return (
    <div className="relative">
    <input
      defaultValue={sp.get("rq") ?? ""} placeholder="Find a roller…" title="Roller name, coating, or size such as 630x2900, then press Enter"
      className={`${big ? "w-full max-w-[26rem] px-4 py-2.5 text-[15px]" : "w-64 px-3 py-1.5 text-sm"} rounded-lg border border-stone-300 bg-white text-stone-900 placeholder:text-stone-500 focus:border-red-500 focus:outline-none`}
      onKeyDown={(e) => {
        if (e.key !== "Enter") return;
        const n = new URLSearchParams(sp.toString());
        const v = (e.target as HTMLInputElement).value.trim();
        if (v) n.set("rq", v); else n.delete("rq");
        start(() => router.push(`/?${n.toString()}`));
      }}
    />
    </div>
  );
}
