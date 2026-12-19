"use client";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

interface Sug { id: number; name: string; in_tally: boolean; city: string | null; state: string | null; via?: string }

/**
 * A search box that searches while you type, and shows the matching companies in a list right under it (pick one, or keep typing).
 * The page list below also narrows a moment after you stop typing, keeping every other filter. Enter and the Search button still work.
 * Used by every list page that has a search box.
 */
export default function LiveSearch({ defaultValue, onChange, className, ...rest }: React.InputHTMLAttributes<HTMLInputElement>) {
  const router = useRouter();
  const path = usePathname();
  const ref = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const sugTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [v, setV] = useState(String(defaultValue ?? ""));
  const [sugs, setSugs] = useState<Sug[]>([]);
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState(-1);
  useEffect(() => () => { clearTimeout(timer.current); clearTimeout(sugTimer.current); }, []);

  const go = (val: string) => {
    const form = ref.current?.form;
    if (!form) return;
    const name = rest.name ?? "q";
    const params = new URLSearchParams();
    new FormData(form).forEach((x, k) => { if (typeof x === "string" && x !== "" && k !== name) params.append(k, x); });
    if (val.trim()) params.set(name, val.trim());
    const qs = params.toString();
    router.replace(qs ? `${path}?${qs}` : path, { scroll: false });
  };
  const type = (val: string) => {
    setV(val); setSel(-1); setOpen(true);
    clearTimeout(timer.current); timer.current = setTimeout(() => go(val), 300);
    clearTimeout(sugTimer.current);
    if (!val.trim()) { setSugs([]); return; }
    sugTimer.current = setTimeout(async () => {
      try { const j = (await (await fetch(`/api/company-suggest?q=${encodeURIComponent(val.trim())}`)).json()) as { items: Sug[] }; setSugs(j.items ?? []); } catch { /* no suggestions */ }
    }, 120);
  };
  const pick = (s: Sug) => { setV(s.name); setOpen(false); setSugs([]); clearTimeout(timer.current); go(s.name); };

  // the box keeps its own width classes on a wrapper (so the list can sit under it), the input fills the wrapper
  const toks = (className ?? "").split(/\s+/).filter(Boolean);
  const layout = toks.filter((t) => /^(w-|flex-|min-w-|max-w-|grow|shrink)/.test(t)).join(" ");
  const look = toks.filter((t) => !/^(w-|flex-|min-w-|max-w-|grow|shrink)/.test(t)).join(" ");
  return (
    <div className={`relative ${layout || "inline-block"}`}>
      <input
        {...rest} ref={ref} value={v} autoComplete="off" className={`${look} w-full`}
        onChange={(e) => { type(e.target.value); onChange?.(e); }}
        onFocus={() => { if (sugs.length) setOpen(true); }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setSel((s) => Math.min(s + 1, sugs.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
          else if (e.key === "Enter" && open && sel >= 0 && sugs[sel]) { e.preventDefault(); pick(sugs[sel]); }
          else if (e.key === "Escape") setOpen(false);
        }}
      />
      {open && v.trim() && (
        <div className="absolute left-0 top-full z-50 mt-1 max-h-80 w-[26rem] max-w-[90vw] overflow-auto rounded-lg border border-stone-400 bg-white shadow-xl">
          {sugs.length === 0 ? (
            <div className="px-3 py-2 text-sm text-stone-950">No company matches “{v.trim()}”</div>
          ) : sugs.map((s, i) => (
            <button key={s.id} type="button" onMouseDown={(e) => { e.preventDefault(); pick(s); }} onMouseEnter={() => setSel(i)}
              className={`flex w-full items-center gap-2 px-3 py-2 text-left text-[13.5px] text-stone-950 ${i === sel ? "bg-stone-100" : "bg-white"} hover:bg-stone-100`}>
              <span className="min-w-0 flex-1 truncate font-medium">{s.name}{s.via ? <span className="ml-1.5 text-[11.5px] font-normal text-stone-600">({s.via})</span> : null}</span>
              {(s.city || s.state) && <span className="shrink-0 text-[12px]">{[s.city, s.state].filter(Boolean).join(", ")}</span>}
              <span className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${s.in_tally ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}>{s.in_tally ? "CLIENT" : "LEAD"}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
