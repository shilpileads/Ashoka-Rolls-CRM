"use client";
import { useState } from "react";
import type { JStep } from "@/lib/journey2";

/** One paper of the order, as a column: what it says, line by line. */
export interface CmpRow { description: string; qty: number; rate: number; dia?: number | null; fl?: number | null }
export interface CmpCol {
  key: string; title: string; no: string; date: string; status: string; rows: CmpRow[];
  before: number; total: number; declared?: number; payment: string; delivery: string; see?: React.ReactNode; mark?: boolean;
}

const rs = (v: number) => `Rs ${Math.round(v).toLocaleString("en-IN")}`;
const day = (d: string) => (/^\d{4}-\d{2}-\d{2}/.test(d) ? new Date(d.slice(0, 10) + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : d);
const sizeOf = (r: CmpRow) => {
  if (r.dia && r.fl) return `${r.dia} × ${r.fl} mm`;
  const s = r.description.replace(/\s+/g, " ");
  const m = /(?:dia|ø)\D{0,8}(\d{2,4})\D{0,40}?(?:face length|f\.?\s?l\.?|x|×)\D{0,8}(\d{3,5})/i.exec(s) ?? /(\d{3,4})\s*(?:mm)?\s*[x×]\s*(\d{3,5})/i.exec(s);
  return m ? `${m[1]} × ${m[2]} mm` : "";
};

// the same roller is put on the same line in every column: by the words they share, "top" never against "bottom"
const SKIP = new Set(["roll", "roller", "rolls", "the", "and", "with", "for", "size", "complete", "coating", "covering", "dia", "length", "face"]);
const words = (s: string) => new Set((s.toLowerCase().match(/[a-z]{3,}|\d{3,}/g) ?? []).filter((w) => !SKIP.has(w)));
function likeness(a: CmpRow, b: CmpRow) {
  const x = words(a.description), y = words(b.description);
  if ((x.has("top") && y.has("bottom")) || (x.has("bottom") && y.has("top"))) return -100;
  let n = 0;
  for (const w of x) if (y.has(w)) n += w === "top" || w === "bottom" ? 5 : 1;
  return n;
}
function align(cols: CmpCol[]): (CmpRow | undefined)[][] {
  const lines: (CmpRow | undefined)[][] = []; // lines[roller][column]
  cols.forEach((c, k) => {
    const free = c.rows.map((_, i) => i), taken = new Set<number>();
    const pairs = c.rows.flatMap((r, i) => lines.map((l, n) => ({ i, n, s: likeness(l.find(Boolean)!, r) }))).filter((p) => p.s > 0).sort((a, b) => b.s - a.s);
    for (const p of pairs) if (free.includes(p.i) && !taken.has(p.n)) { lines[p.n][k] = c.rows[p.i]; taken.add(p.n); free.splice(free.indexOf(p.i), 1); }
    for (const i of free) {
      const n = lines.findIndex((l, m) => !taken.has(m) && likeness(l.find(Boolean)!, c.rows[i]) >= 0);
      if (n >= 0) { lines[n][k] = c.rows[i]; taken.add(n); } else { const l: (CmpRow | undefined)[] = []; l[k] = c.rows[i]; taken.add(lines.push(l) - 1); }
    }
  });
  return lines;
}

const th = "border border-stone-300 bg-stone-100 px-2 py-1.5 text-left align-top text-[12px] font-bold text-stone-900";
const label = "border border-stone-300 bg-stone-50 px-2 py-1 text-left align-top text-[11.5px] font-bold uppercase tracking-wide text-stone-600";
const td = "border border-stone-300 px-2 py-1 align-top text-[12.5px] text-stone-900";

/** A row of the table; where the columns that say something do not agree, it is marked. */
function Row({ name, values, shown, check = true, small }: { name: string; values: (string | number)[]; shown?: React.ReactNode[]; check?: boolean; small?: boolean }) {
  const said = values.filter((v) => v !== "" && v !== 0);
  if (!said.length) return null;
  const nums = said.filter((v): v is number => typeof v === "number");
  const differs = check && (nums.length === said.length ? Math.max(...nums) - Math.min(...nums) > 1.5 : new Set(said.map((v) => String(v).toLowerCase().replace(/\s+/g, ""))).size > 1);
  return (
    <tr className={differs ? "bg-amber-50" : ""}>
      <th className={`${label} ${differs ? "!bg-amber-100 !text-amber-950" : ""}`}>{name}{differs ? <span className="block text-[10px] normal-case">differs</span> : null}</th>
      {values.map((v, i) => <td key={i} className={`${td} ${small ? "text-[11.5px] leading-snug text-stone-700" : ""}`}>{v === "" || v === 0 ? <span className="text-stone-300">—</span> : shown?.[i] ?? v}</td>)}
    </tr>
  );
}

/** Every paper of the order side by side. */
export function Compare({ cols }: { cols: CmpCol[] }) {
  const lines = align(cols);
  const [full, setFull] = useState(false);
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[46rem] table-fixed border-collapse bg-white">
        <colgroup><col className="w-28" />{cols.map((c) => <col key={c.key} />)}</colgroup>
        <thead><tr><th className={th} />{cols.map((c) => <th key={c.key} className={`${th} ${c.key === "pi" || c.mark ? "!bg-red-50" : ""}`}>{c.title}{c.see ? <div className="mt-1">{c.see}</div> : null}</th>)}</tr></thead>
        <tbody>
          <Row name="Number" values={cols.map((c) => c.no)} check={false} />
          <Row name="Date" values={cols.map((c) => day(c.date))} check={false} />
          <Row name="Status" values={cols.map((c) => c.status)} check={false} />
          {lines.map((l, n) => (
            <RollerRows key={n} n={n} full={full} cells={cols.map((_, k) => l[k])} />
          ))}
          <tr><td className="border border-stone-300 bg-stone-200 px-2 py-0.5 text-[11px] font-bold uppercase text-stone-700" colSpan={cols.length + 1}>Money</td></tr>
          <Row name="Before tax" values={cols.map((c) => c.before)} shown={cols.map((c) => rs(c.before))} />
          <Row name="With tax" values={cols.map((c) => c.total)} shown={cols.map((c) => <b key="t">{rs(c.total)}</b>)} />
          <Row name="Roller's own value" values={cols.map((c) => c.declared ?? 0)} shown={cols.map((c) => <span key="d">{rs(c.declared ?? 0)}<span className="block text-[11px] text-stone-500">not our price</span></span>)} check={false} />
          <Row name="Payment" values={cols.map((c) => c.payment)} check={false} />
          <Row name="Delivery" values={cols.map((c) => c.delivery)} check={false} />
        </tbody>
      </table>
      <button type="button" onClick={() => setFull(!full)} className="mt-1 text-[12px] font-semibold text-red-700 underline">{full ? "Show short descriptions" : "Show full descriptions"}</button>
    </div>
  );
}
function RollerRows({ n, cells, full }: { n: number; cells: (CmpRow | undefined)[]; full: boolean }) {
  return (
    <>
      <tr><td className="border border-stone-300 bg-stone-200 px-2 py-0.5 text-[11px] font-bold uppercase text-stone-700" colSpan={cells.length + 1}>Roller {n + 1}</td></tr>
      <Row name="Description" values={cells.map((r) => r?.description.replace(/\s+/g, " ") ?? "")} shown={cells.map((r) => <div key="d" className={full ? "" : "line-clamp-3"} title={r?.description}>{r?.description.replace(/\s+/g, " ")}</div>)} check={false} small />
      <Row name="Size" values={cells.map((r) => (r ? sizeOf(r) : ""))} />
      <Row name="Qty" values={cells.map((r) => (r ? `${r.qty} no` : ""))} />
      <Row name="Rate each" values={cells.map((r) => r?.rate ?? 0)} shown={cells.map((r) => <b key="r">{rs(r?.rate ?? 0)}</b>)} />
    </>
  );
}

/** The journey in columns: one per step, with its date and where it was seen. */
export function JourneyTable({ steps, adding }: { steps: JStep[]; adding?: Record<string, string> }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[46rem] table-fixed border-collapse bg-white text-center">
        <thead><tr>{steps.map((s) => <th key={s.key} className="border border-stone-300 bg-stone-100 px-1 py-1 text-[11.5px] font-bold text-stone-800">{s.label}</th>)}</tr></thead>
        <tbody><tr>{steps.map((s) => (
          <td key={s.key} className={`border border-stone-300 px-1 py-1 align-top text-[11.5px] ${adding?.[s.key] ? "bg-red-50" : s.state === "app" ? "bg-emerald-50" : s.state === "mail" ? "bg-sky-50" : ""}`}>
            {adding?.[s.key] ? <span className="font-bold uppercase text-red-700">{adding[s.key]}</span> : s.state === "none" ? <span className="text-stone-300">—</span> : (
              <><span className="font-bold text-emerald-800">✓</span> {s.date ? new Date(s.date.slice(0, 10) + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short" }) : "done"}{s.state === "mail" ? <span className="block text-[10px] text-sky-900">by mail</span> : null}</>
            )}
          </td>))}
        </tr></tbody>
      </table>
    </div>
  );
}
