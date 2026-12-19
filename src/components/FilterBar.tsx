"use client";
import { useEffect, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";

interface Opt { key: string; label: string }
type Counts = Record<string, Record<string, number>>;
export interface FilterBarProps {
  periods: Opt[]; locations: string[]; markets: string[]; industries: string[]; ctypes: string[]; managers: Opt[];
  basePath?: string; defaultMode?: "in" | "out" | "all"; counts?: Counts; showPeriod?: boolean; hideManager?: boolean; clients?: { id: number; name: string; in_tally?: boolean }[];
}

const MONTHS = ["Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb", "Mar"];
const MULTI = ["location", "market", "industry", "ctype", "type", "manager", "jw", "client", "bucket"];
const fyOf = (d: Date) => (d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1);
const fyName = (s: number) => `FY ${s}-${String((s + 1) % 100).padStart(2, "0")}`;
const fyShort = (st: number) => `FY ${String(st % 100).padStart(2, "0")}-${String((st + 1) % 100).padStart(2, "0")}`;

export default function FilterBar(p: FilterBarProps) {
  const router = useRouter();
  const sp = useSearchParams();
  const showPeriod = p.showPeriod !== false;
  const [open, setOpen] = useState("");
  const [pending, startTransition] = useTransition();
  const [pf, setPf] = useState(sp.get("pf") ?? "");
  const [pt, setPt] = useState(sp.get("pt") ?? "");

  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 60_000);
    return () => clearInterval(t);
  }, [router]);

  const today = new Date();
  const curFy = fyOf(today);
  const period = sp.get("period") || "fy0";
  const selMonth = /^m(\d{4})-(\d{2})$/.exec(period);
  const [monthFy, setMonthFy] = useState(
    selMonth ? fyOf(new Date(parseInt(selMonth[1], 10), parseInt(selMonth[2], 10) - 1, 1)) : /^fy\d{4}$/.test(period) ? parseInt(period.slice(2), 10) : curFy,
  );

  const all = (k: string) => sp.getAll(k);
  const on = (k: string, v: string) => all(k).includes(v);
  const go = (n: URLSearchParams) => startTransition(() => router.push(`${p.basePath ?? "/"}?${n.toString()}`));
  const setPeriod = (v: string) => {
    const n = new URLSearchParams(sp.toString());
    n.set("period", v); n.delete("m");
    setOpen(""); go(n);
  };
  const toggle = (k: string, v: string) => {
    const cur = all(k);
    const next = cur.includes(v) ? cur.filter((x) => x !== v) : [...cur, v];
    const n = new URLSearchParams(sp.toString());
    n.delete(k); next.forEach((x) => n.append(k, x)); n.delete("m");
    if (k === "type" && !next.includes("jobwork")) n.delete("jw");
    if (k === "location" && next.length) { const t = n.getAll("tally").filter((x) => x !== "out"); n.delete("tally"); t.forEach((x) => n.append("tally", x)); }
    go(n);
  };
  const rawTally = sp.get("tally");
  const mode: "in" | "out" | "all" = rawTally === "out" ? "out" : rawTally === "all" ? "all" : rawTally === "in" ? "in" : (p.defaultMode ?? "in");
  const setMode = (v: "in" | "out" | "all") => {
    const n = new URLSearchParams(sp.toString());
    n.set("tally", v); n.delete("m");
    if (v === "out") n.delete("location");
    if (v !== "out") n.delete("bucket");
    setOpen(""); go(n);
  };
  const tIn = p.counts?.tally?.in, tOut = p.counts?.tally?.out;
  const c = p.counts ?? {};

  // ---- period label
  const isMonth = !!selMonth;
  const monthLabel = selMonth ? new Date(parseInt(selMonth[1], 10), parseInt(selMonth[2], 10) - 1, 1).toLocaleDateString("en-GB", { month: "short", year: "numeric" }) : "";
  const periodLabel =
    isMonth ? monthLabel : period === "fy0" ? fyShort(curFy) : /^fy\d{4}$/.test(period) ? fyShort(parseInt(period.slice(2), 10)) :
    /^y\d{4}$/.test(period) ? period.slice(1) : period === "l12" ? "Last 12 months" : period === "q0" ? "This quarter" :
    period === "d7" ? "7 days" : period === "d15" ? "15 days" : period === "d30" ? "30 days" : period === "all" ? "All time" :
    period === "custom" ? `${sp.get("pf") ?? "…"} → ${sp.get("pt") ?? "…"}` : "Period";

  const firstNames = (opts: Opt[]): Opt[] => {
    const firsts = opts.map((o) => o.label.split(" ")[0]);
    return opts.map((o, i) => ({ key: o.key, label: firsts[i].length > 1 && firsts.filter((x) => x === firsts[i]).length === 1 ? firsts[i] : o.label }));
  };
  const filterCount = MULTI.filter((k) => k !== "client").reduce((a, k) => a + all(k).length, 0);

  // ---- parts
  const seg = (active: boolean) =>
    `whitespace-nowrap rounded-md px-2.5 py-0.5 text-[12px] font-semibold transition ${active ? "bg-white text-red-700 shadow-sm ring-1 ring-stone-300" : "text-stone-900 hover:bg-white/70"}`;

  /** A header with its options inside: shows what is chosen, opens a checklist with counts. */
  const Header = ({ id, label, value, active, children, width = "w-60" }: { id: string; label: string; value: string; active: boolean; children: React.ReactNode; width?: string }) => (
    <div className="relative">
      <button type="button" onClick={() => setOpen(open === id ? "" : id)}
        className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[12px] leading-4 transition ${active ? "border-red-300 bg-red-50 text-stone-950" : "border-stone-300 bg-white text-stone-950 hover:border-stone-500"}`}>
        <span className="font-bold">{label}</span>
        {value && <span className={`max-w-[9rem] truncate font-medium ${active ? "text-red-700" : "text-stone-700"}`}>{value}</span>}
        <span className="text-[9px] text-stone-700">▾</span>
      </button>
      {open === id && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen("")} />
          <div className={`absolute left-0 top-full z-30 mt-1.5 max-h-[22rem] overflow-y-auto rounded-xl border border-stone-300 bg-white p-1.5 shadow-xl ${width}`}>{children}</div>
        </>
      )}
    </div>
  );
  const Check = ({ k, options, counts }: { k: string; options: Opt[]; counts?: Record<string, number> }) => (
    <>
      {options.map((o) => {
        const a = on(k, o.key);
        return (
          <button key={o.key} type="button" onClick={() => toggle(k, o.key)}
            className={`flex w-full items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-left text-[12.5px] hover:bg-stone-100 ${a ? "font-semibold text-red-700" : "text-stone-950"}`}>
            <span className="flex items-center gap-2">
              <span className={`flex h-3.5 w-3.5 items-center justify-center rounded border text-[10px] leading-none ${a ? "border-red-600 bg-red-600 text-white" : "border-stone-400 bg-white"}`}>{a ? "✓" : ""}</span>
              {o.label}
            </span>
            {counts && <span className="tabular-nums text-[12px] font-semibold text-stone-700">{counts[o.key] ?? 0}</span>}
          </button>
        );
      })}
    </>
  );
  const sel = (k: string, labelOf: (v: string) => string = (v) => v) => {
    const v = all(k);
    return v.length === 0 ? "" : v.length === 1 ? labelOf(v[0]) : `${labelOf(v[0])} +${v.length - 1}`;
  };
  const presetBtn = (label: string, key: string) => (
    <button key={key} type="button" onClick={() => setPeriod(key)}
      className={`rounded-lg px-2 py-1.5 text-left text-[12.5px] hover:bg-stone-100 ${period === key ? "font-semibold text-red-700" : "text-stone-950"}`}>{label}</button>
  );

  return (
    <div className="relative mb-4 rounded-2xl border border-stone-300 bg-white px-2.5 py-2 shadow-[0_1px_3px_rgba(28,25,23,0.08)]">
      {pending && <div className="absolute inset-x-0 top-0 h-0.5 overflow-hidden rounded-t-2xl bg-red-100"><div className="h-0.5 w-1/3 animate-[slide_1s_ease-in-out_infinite] bg-red-600" /></div>}
      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1.5">
        {/* who */}
        <div className="inline-flex rounded-lg bg-stone-200/70 p-0.5">
          <button type="button" className={seg(mode === "in")} onClick={() => setMode("in")}>Clients{tIn !== undefined && <span className="ml-1.5 tabular-nums text-[12px] font-bold text-stone-700">{tIn}</span>}</button>
          <button type="button" className={seg(mode === "out")} onClick={() => setMode("out")}>Leads{tOut !== undefined && <span className="ml-1.5 tabular-nums text-[12px] font-bold text-stone-700">{tOut}</span>}</button>
          <button type="button" className={seg(mode === "all")} onClick={() => setMode("all")}>All{tIn !== undefined && tOut !== undefined && <span className="ml-1.5 tabular-nums text-[12px] font-bold text-stone-700">{tIn + tOut}</span>}</button>
        </div>
        <span className="h-5 w-px bg-stone-300" />

        {/* each filter is a header; its options live inside */}
        {showPeriod && (
          <Header id="period" label="Period" value={periodLabel} active={period !== "fy0"} width="w-[21rem]">
            <div className="grid grid-cols-2 gap-0.5">
              {presetBtn("7 days", "d7")}{presetBtn("15 days", "d15")}{presetBtn("30 days", "d30")}{presetBtn("This quarter", "q0")}
              {presetBtn("Last 12 months", "l12")}{presetBtn("All time", "all")}
            </div>
            <div className="mt-1 border-t border-stone-200 px-1 pt-2">
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wide text-stone-700">Month</span>
                <span className="flex items-center gap-1.5 text-[12px] font-semibold">
                  <button type="button" className="rounded border border-stone-300 px-1.5 hover:bg-stone-100" onClick={() => setMonthFy((v) => v - 1)}>‹</button>
                  {fyName(monthFy)}
                  <button type="button" disabled={monthFy >= curFy} className="rounded border border-stone-300 px-1.5 hover:bg-stone-100 disabled:opacity-30" onClick={() => setMonthFy((v) => Math.min(curFy, v + 1))}>›</button>
                </span>
              </div>
              <div className="grid grid-cols-6 gap-1">
                {MONTHS.map((name, i) => {
                  const cal = i < 9 ? monthFy : monthFy + 1;
                  const mNum = ((i + 3) % 12) + 1;
                  const key = `m${cal}-${String(mNum).padStart(2, "0")}`;
                  const future = new Date(cal, mNum - 1, 1) > today;
                  return <button key={key} type="button" disabled={future} onClick={() => setPeriod(key)}
                    className={`rounded-md border px-1 py-1 text-[12px] ${period === key ? "border-red-600 bg-red-600 text-white" : "border-stone-300 text-stone-950 hover:bg-stone-100"} ${future ? "opacity-30" : ""}`}>{name}</button>;
                })}
              </div>
            </div>
            <div className="mt-2 border-t border-stone-200 px-1 pt-2">
              <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-stone-700">Year</div>
              <div className="flex flex-wrap gap-1">
                <button type="button" onClick={() => setPeriod("fy0")} className={`rounded-md border px-2 py-1 text-[12px] ${period === "fy0" ? "border-red-600 bg-red-600 text-white" : "border-stone-300 hover:bg-stone-100"}`}>{fyShort(curFy)}</button>
                {Array.from({ length: Math.min(4, curFy - 2018) }, (_, i) => curFy - 1 - i).map((s) => (
                  <button key={s} type="button" onClick={() => setPeriod(`fy${s}`)} className={`rounded-md border px-2 py-1 text-[12px] ${period === `fy${s}` ? "border-red-600 bg-red-600 text-white" : "border-stone-300 hover:bg-stone-100"}`}>{fyShort(s)}</button>
                ))}
                {[today.getFullYear(), today.getFullYear() - 1].map((y) => (
                  <button key={y} type="button" onClick={() => setPeriod(`y${y}`)} className={`rounded-md border px-2 py-1 text-[12px] ${period === `y${y}` ? "border-red-600 bg-red-600 text-white" : "border-stone-300 hover:bg-stone-100"}`}>{y}</button>
                ))}
              </div>
            </div>
            <div className="mt-2 border-t border-stone-200 px-1 pb-1 pt-2">
              <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-stone-700">Custom</div>
              <div className="flex items-center gap-1.5">
                <input type="date" value={pf} onChange={(e) => setPf(e.target.value)} className="w-full rounded-md border border-stone-300 px-1.5 py-1 text-[12px]" />
                <input type="date" value={pt} onChange={(e) => setPt(e.target.value)} className="w-full rounded-md border border-stone-300 px-1.5 py-1 text-[12px]" />
                <button type="button" disabled={!pf && !pt} className="rounded-md bg-red-600 px-2.5 py-1 text-[12px] font-semibold text-white disabled:opacity-40"
                  onClick={() => {
                    const n = new URLSearchParams(sp.toString());
                    n.set("period", "custom"); n.delete("m");
                    if (pf) n.set("pf", pf); else n.delete("pf");
                    if (pt) n.set("pt", pt); else n.delete("pt");
                    setOpen(""); go(n);
                  }}>Go</button>
              </div>
            </div>
          </Header>
        )}

        {mode !== "out" && (
          <Header id="location" label="Location" value={sel("location")} active={all("location").length > 0}>
            <Check k="location" options={p.locations.filter((x) => x !== "none").map((l) => ({ key: l, label: l }))} counts={c.location} />
          </Header>
        )}
        {mode === "out" && (
          <Header id="bucket" label="Lead status" value={sel("bucket", (v) => v[0].toUpperCase() + v.slice(1))} active={all("bucket").length > 0}>
            <Check k="bucket" options={[{ key: "active", label: "Active" }, { key: "dormant", label: "Dormant" }, { key: "lost", label: "Lost" }]} counts={c.bucket} />
          </Header>
        )}
        <Header id="market" label="Market" value={sel("market")} active={all("market").length > 0}>
          <Check k="market" options={p.markets.filter((x) => x !== "none").map((l) => ({ key: l, label: l }))} counts={c.market} />
        </Header>
        <Header id="work" label="Work" value={[...all("type").map((v) => (v === "jobwork" ? "Jobwork" : "New rolls")), ...all("jw")].slice(0, 2).join(", ")} active={all("type").length + all("jw").length > 0}>
          <Check k="type" options={[{ key: "jobwork", label: "Jobwork" }, { key: "new_roll", label: "New rolls" }]} counts={c.type} />
          {on("type", "jobwork") && (
            <div className="mt-1 border-t border-stone-200 pt-1">
              <div className="px-2 pb-0.5 text-[10.5px] font-bold uppercase tracking-wide text-stone-700">Kind of job work</div>
              <Check k="jw" options={[{ key: "Recoating", label: "Recoating" }, { key: "Grinding", label: "Grinding" }, { key: "Repair", label: "Repair" }, { key: "Unspecified", label: "Kind not stated" }]} counts={c.jw} />
            </div>
          )}
        </Header>
        {p.industries.length > 0 && (
          <Header id="industry" label="Industry" value={sel("industry")} active={all("industry").length > 0} width="w-72">
            <Check k="industry" options={p.industries.map((l) => ({ key: l, label: l }))} counts={c.industry} />
          </Header>
        )}
        {!p.hideManager && (
          <Header id="manager" label="Manager" value={sel("manager", (v) => firstNames(p.managers).find((m) => m.key === v)?.label ?? v)} active={all("manager").length > 0}>
            <Check k="manager" options={firstNames(p.managers)} counts={c.manager} />
          </Header>
        )}

        {filterCount > 0 && (
          <button type="button" className="rounded-lg border border-red-300 bg-red-50 px-2 py-1 text-[12px] font-bold text-red-700 hover:bg-red-100" onClick={() => {
            const n = new URLSearchParams(sp.toString());
            MULTI.forEach((k) => n.delete(k)); n.delete("m"); n.delete("rq");
            go(n);
          }}>Clear all</button>
        )}

        {/* find a roller */}
        <div className="ml-auto w-40 flex-none">
          <input
            defaultValue={sp.get("rq") ?? ""} placeholder="Find a roller…" title="Roller name, coating, drawing no. or size such as 630x2900, then press Enter"
            className="w-full rounded-lg border border-stone-300 bg-white px-2 py-1 text-[12px] text-stone-950 placeholder:text-stone-600 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-100"
            onKeyDown={(e) => { if (e.key === "Enter") { const n = new URLSearchParams(sp.toString()); const v = (e.target as HTMLInputElement).value.trim(); if (v) n.set("rq", v); else n.delete("rq"); go(n); } }}
          />
        </div>
        {/* find a company */}
        {p.clients && (
          <div className="w-44 flex-none">
            <input
              list="client-options" placeholder="Find a company…"
              className="w-full rounded-lg border border-stone-300 bg-white px-2 py-1 text-[12px] text-stone-950 placeholder:text-stone-600 focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-100"
              onChange={(e) => {
                const hit = p.clients!.find((cl) => cl.name.toLowerCase() === e.target.value.trim().toLowerCase());
                if (hit && !on("client", String(hit.id))) { toggle("client", String(hit.id)); e.target.value = ""; }
              }}
            />
            <datalist id="client-options">
              {p.clients.map((cl) => <option key={cl.id} value={cl.name} label={cl.in_tally === undefined ? undefined : cl.in_tally ? "● Client" : "○ Lead"} />)}
            </datalist>
          </div>
        )}
      </div>

      {all("client").length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {all("client").map((id) => (
            <button key={id} type="button" onClick={() => toggle("client", id)} title="Remove" className="max-w-full truncate rounded-full bg-stone-900 px-2.5 py-0.5 text-[12px] font-medium text-white">
              {p.clients?.find((cl) => String(cl.id) === id)?.name ?? `#${id}`} ✕
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
