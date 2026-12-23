"use client";
import { useState } from "react";
import { PI, STEEL_DENSITY, n } from "@/lib/costing";
import { RULES, RULE_POINTS, sheetCost } from "@/lib/costRules";
import SheetRef from "@/components/SheetRef";
import RateRef, { type RefRow } from "@/components/RateRef";

type Steel = { kind: string; label: string; rs_per_kg: number };
const inr = (v: number) => (Math.round(v) || 0).toLocaleString("en-IN");
const fx = (v: number, d = 1) => (Number.isFinite(v) && v !== 0 ? v.toLocaleString("en-IN", { maximumFractionDigits: d, minimumFractionDigits: d }) : "0");
const cell = "h-9 w-full rounded-md border border-amber-300 bg-amber-50 px-2 text-right text-[13px] tabular-nums text-stone-950 placeholder:text-stone-700 focus:border-red-500 focus:outline-none";
const sel = "h-9 w-full rounded-md border border-amber-300 bg-amber-50 px-2 text-[13px] text-stone-950 focus:border-red-500 focus:outline-none";
const Eq = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => <div className={className}>{children}</div>;
// one working line: what it is | the formula in words, then the sum with the real numbers | the result
const Ln = ({ l, w, f, r }: { l: string; w?: string; f?: React.ReactNode; r: React.ReactNode }) => (
  <div className="grid grid-cols-[8rem_1fr_auto] items-baseline gap-x-3 py-0.5"><span className="text-stone-700">{l}</span><span>{w && <span className="block text-[11.5px] italic text-stone-600">{w}</span>}{f && <span className="mt-0.5 inline-block rounded bg-indigo-50 px-1.5 py-0.5 font-medium text-indigo-950">{f}</span>}</span><b className="text-right text-stone-950">{r}</b></div>
);
// the formula in words (grey, italic) and, under it, the same sum with the real numbers (indigo chip): sits right under its own box
const N = (w?: string, f?: React.ReactNode) => (w || f) ? (
  <div className="mt-1 text-[11.5px] leading-snug">{w && <div className="italic text-stone-600">{w}</div>}{f && <span className="mt-0.5 inline-block rounded bg-indigo-50 px-1.5 py-0.5 font-medium tabular-nums text-indigo-950">{f}</span>}</div>
) : null;
const B = ({ children }: { children: React.ReactNode }) => <b className="text-stone-950">{children}</b>;

/**
 * The costing sheet of a new roll, inside the quotation line, worked in the order of the rules: the roll, pipe, hub, shaft, margin, coating, the rest.
 * Yellow boxes are typed in; every box that is left empty is worked out by a rule, and the working is written under it with the real numbers.
 * It works on the same values the quotation line holds, so editing here edits the quotation.
 */
export default function CostSheet({ v, set, steel, coatRate, qty, footer, rateRows }: {
  rateRows?: RefRow[];
  v: Record<string, string>; set: (k: string, val: string) => void; steel: Steel[]; coatRate: { value: number; where: string }; qty: number; footer?: React.ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  const [rules, setRules] = useState(false);
  const { d, cost: k } = sheetCost(v, coatRate.value);
  const ci = d.material === "ci";
  const missing: string[] = [];
  if (!d.finished) missing.push("roller dia"); if (!d.face) missing.push("face length"); if (!d.thk) missing.push("shell thickness"); if (!d.pipeRate) missing.push("pipe Rs/kg");
  if (!d.hubKg) missing.push("hub weight"); if (!d.shaftDia) missing.push("shaft dia"); else { if (!d.shaftLen) missing.push("journal lengths"); if (!d.shaftRate) missing.push("shaft Rs/kg"); }
  if (!coatRate.value) missing.push("coating rate per sq cm"); if (!d.machining) missing.push("machining Rs");

  const box = (label: string, key: string, w = "w-28", placeholder = "", nt?: React.ReactNode) => (
    <label className={`block ${w} text-[11px] font-medium text-stone-900`}>{label}
      <input value={v[key] ?? ""} placeholder={placeholder} onChange={(e) => set(key, e.target.value)} className={`${cell} mt-1`} inputMode="decimal" />{nt}
    </label>
  );
  const boxS = (label: string, key: string, w: string, placeholder: string, sugg: [string, string][], nt?: React.ReactNode) => (
    <label className={`block ${w} text-[11px] font-medium text-stone-900`}>{label}
      <div className="mt-1 flex gap-1.5">
        <input value={v[key] ?? ""} placeholder={placeholder} onChange={(e) => set(key, e.target.value)} className={`${cell} w-20 shrink-0`} inputMode="decimal" />
        <select value="" onChange={(e) => e.target.value && set(key, e.target.value)} className="h-9 min-w-0 flex-1 rounded-md border border-stone-300 bg-white px-1 text-[11.5px] text-stone-900">
          <option value="">suggest…</option>{sugg.map(([val, t]) => <option key={val} value={val}>{t}</option>)}
        </select>
      </div>{nt}
    </label>
  );
  const text = (label: string, key: string, w: string, placeholder: string, nt?: React.ReactNode) => (
    <label className={`block ${w} text-[11px] font-medium text-stone-900`}>{label}
      <input value={v[key] ?? ""} placeholder={placeholder} onChange={(e) => set(key, e.target.value)} className={`${cell} mt-1 text-left`} />{nt}
    </label>
  );
  const rate = (label: string, key: string, kind: string, placeholder = "", nt?: React.ReactNode) => (
    <label className="block w-48 text-[11px] font-medium text-stone-900">{label}
      <div className="mt-1 flex gap-1.5">
        <input value={v[key] ?? ""} placeholder={placeholder} onChange={(e) => set(key, e.target.value)} className={`${cell} w-20 shrink-0`} inputMode="decimal" />
        <select value="" onChange={(e) => e.target.value && set(key, e.target.value)} className="h-9 min-w-0 flex-1 rounded-md border border-stone-300 bg-white px-1 text-[11.5px] text-stone-900">
          <option value="">pick…</option>{steel.filter((s) => s.kind === kind).map((s) => <option key={s.label} value={s.rs_per_kg}>{s.label}</option>)}
        </select>
      </div>{nt}
    </label>
  );
  const TONE: Record<string, [string, string]> = {
    main: ["bg-indigo-50", "border-indigo-300"], pipe: ["bg-teal-50", "border-teal-300"], hub: ["bg-orange-50", "border-orange-300"], shaft: ["bg-emerald-50", "border-emerald-300"],
    plain: ["bg-stone-100", "border-stone-300"], coat: ["bg-sky-50", "border-sky-300"], price: ["bg-rose-50", "border-rose-300"],
  };
  // read-only result box, same look as an input box but grey: the weight and the cost the rule arrives at
  const res = (label: string, value: string, w = "w-32", nt?: React.ReactNode) => (
    <div className={`block ${w} text-[11px] font-medium text-stone-900`}>{label}
      <div className="mt-1 flex h-9 items-center justify-end rounded-md border border-stone-300 bg-stone-100 px-2 text-[13px] font-semibold tabular-nums text-stone-950">{value}</div>{nt}
    </div>
  );
  const block = (tone: string, no: string, title: string, right: React.ReactNode, inputs: React.ReactNode, results: React.ReactNode, working: React.ReactNode, open = true) => {
    const [bg, line] = TONE[tone] ?? TONE.plain;
    return (
      <details open={open} className={`group mx-3 mb-2 overflow-hidden rounded-xl border bg-white ${line}`}>
        <summary className={`flex cursor-pointer list-none items-center gap-2 px-3 py-2.5 [&::-webkit-details-marker]:hidden ${bg}`}>
          <span className="text-stone-700 transition group-open:rotate-90">▸</span>
          <span className="text-[15px] font-bold text-stone-950"><span className="mr-1.5 text-stone-700">{no}</span>{title}</span>
          <span className="ml-auto text-[13px] font-semibold tabular-nums text-stone-950">{right}</span>
        </summary>
        <div className={`border-t ${line}`}>
          {inputs && <div className="flex flex-wrap items-start gap-x-3 gap-y-2 px-3 pt-3">{inputs}</div>}
          {results && <div className="flex flex-wrap items-start gap-x-3 gap-y-2 px-3 pt-3">{results}</div>}
          {working && <div className="m-3 space-y-0.5 rounded-md bg-stone-50 px-3 py-2 text-[12px] leading-relaxed tabular-nums text-stone-950">{working}</div>}
          <div className="pb-3" />
        </div>
      </details>
    );
  };
  const copy = () => {
    const t = `Roll: finished ${v.dia || "?"} × face ${v.fl || "?"} · pipe ${fx(d.pipeOd, 0)} × ${v.thk || "?"} thk · ${ci ? "cast iron" : "steel"} · bearing ${v.bearingNo || "?"}\nStill needed from you: ${missing.length ? missing.join(", ") : "nothing"}.`;
    void navigator.clipboard.writeText(t); setCopied(true); setTimeout(() => setCopied(false), 2000);
  };
  const hubName = ci ? "Flange (cast iron, bolted)" : "Hub / Casting (journals)";

  return (
    <div className="mt-2 rounded-lg border border-stone-300 bg-white text-[13px]">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-stone-50 px-3 py-2">
        <b className="text-stone-950">Costing</b>
        <span className="text-[11.5px] text-stone-900">Yellow boxes: type to change · an empty box is worked out by the rule shown under it · π = {PI}, steel density = {STEEL_DENSITY}</span>
      </div>

      <div className="pt-2" />
      {block("main", "", "Size", ci ? "Cast iron · flange" : "Steel · hub",
        <>
          {box("Roller dia, with coating (mm)", "dia", "w-44", "", N("includes the coating"))}
          {box("Face length (mm)", "fl", "w-44")}
          {box("Coating thickness on drawing (mm)", "coatThk", "w-52", "", N("the client's coating thickness; used each side", n(v.coatThk) ? `${fx(n(v.coatThk), 0)} mm` : "not given: standard 20 mm"))}
        </>, null, null)}

      {block("pipe", "1", "Pipe / Shell", k.pipeKg > 0 ? `${fx(k.pipeKg)} kg · ₹ ${inr(k.pipeAmt)}` : "—",
        <>
          {text("Pipe / shell material", "shellMat", "w-56", "e.g. M.S. seamless")}
          {boxS("Coating each side (mm)", "coatAllow", "w-60", String(d.allowEach), [["20", "20 (standard)"], ["25", "25 (client asked)"]], N("the client's coating thickness, else 20 mm", `${fx(d.allowEach, 0)} mm`))}
          {box("Pipe dia = OD (mm)", "od", "w-56", d.pipeOdAuto ? fx(d.pipeOd, 0) : "", N("roller dia − 2 × coating each side", d.pipeOdAuto ? `${fx(d.finished, 0)} − 2 × ${fx(d.allowEach, 0)} = ${fx(d.pipeOd, 0)}` : `${fx(d.pipeOd, 0)}`))}
          {boxS("Wall thickness (mm)", "thk", "w-60", String(RULES.defaultThk), [["55", "55 (recommended)"], ["50", "50"], ["60", "60"], ["65", "65"]], N("the client's wall, else 55 mm", `${fx(d.thk, 0)} mm${d.thkAssumed ? " (client has not said)" : ""}`))}
          {res("Pipe ID (mm)", d.pipeId > 0 ? fx(d.pipeId, 0) : "", "w-56", N("OD − 2 × wall", `${fx(d.pipeOd, 0)} − 2 × ${fx(d.thk, 0)} = ${fx(d.pipeId, 0)}`))}
          {res("Length (mm)", fx(d.pipeLen, 0), "w-56", N("the face length"))}
          {res("Pipe weight (kg)", k.pipeKg > 0 ? fx(k.pipeKg) : "", "w-full max-w-xl", N(`${PI} ÷ 4 × (OD² − ID²) × length × ${STEEL_DENSITY} ÷ 1,000,000`, `${PI} ÷ 4 × (${fx(d.pipeOd, 0)}² − ${fx(d.pipeId, 0)}²) × ${fx(d.pipeLen, 0)} × ${STEEL_DENSITY} ÷ 1,000,000 = ${fx(k.pipeKg)}`))}
          {rate("Rs per kg", "pipeRate", "pipe", String(d.pipeRate), N(d.pipeRateTyped ? "typed" : ci ? "cast iron pipe rate" : "steel pipe rate", `₹ ${fx(d.pipeRate, 0)} per kg`))}
          {res("Pipe cost (₹)", k.pipeAmt > 0 ? inr(k.pipeAmt) : "", "w-56", N("weight × rate", `${fx(k.pipeKg)} × ${fx(d.pipeRate, 0)} = ${inr(k.pipeAmt)}`))}
        </>, null, null)}

      {block("hub", "2", hubName, d.hubKg > 0 ? `${fx(d.hubKg, 0)} kg · ₹ ${inr(k.castingAmt)}` : "—",
        <>
          {box(ci ? "Flange weight (kg)" : "Hub weight (kg)", "castingKg", "w-72", d.hubKgTyped ? "" : d.hubKg ? fx(d.hubKg, 0) : "", N(ci ? "from the flange sheet, by roller dia and bearing" : "from the hub sheet, by pipe dia", d.hubKg ? (ci ? d.hubHow : `pipe dia ${fx(d.pipeOd, 0)} → ${d.hubHow}`) : "not found yet"))}
          {box("Rs per kg", "castingRate", "w-56", String(d.hubRate), N("the rate rule", d.hubRateHow))}
          {res(ci ? "Flange cost (₹)" : "Hub cost (₹)", inr(k.castingAmt), "w-56", N("weight × rate", `${fx(d.hubKg, 0)} × ${fx(d.hubRate, 0)} = ${inr(k.castingAmt)}`))}
          <div className="w-full"><SheetRef kind={ci ? "flange" : "hub"} pipeOd={d.pipeOd} dia={d.finished} bearing={v.bearingNo ?? ""} /></div>
        </>, null, null)}

      {block("shaft", "3", "Shaft", k.shaftKg > 0 ? `${fx(k.shaftKg)} kg · ₹ ${inr(k.shaftAmt)}` : "—",
        <>
          {box("Shaft dia on drawing (mm)", "shaftDia", "w-52")}
          {box("Extra added (mm)", "shaftTol", "w-52", String(RULES.shaftExtra))}
          {res("Shaft dia (mm)", fx(d.shaftDia, 0), "w-52", N("drawing dia + extra", `${fx(d.shaftDrawing, 0)} + ${fx(d.shaftExtra, 0)} = ${fx(d.shaftDia, 0)}`))}
          {text("Journal lengths, one side (mm)", "jLens", "w-60", "e.g. 218+261+150")}
          {res("Journals, both sides (mm)", d.lensSum > 0 ? fx(d.lensBoth, 0) : "", "w-60", N("(journal lengths, one side) × 2", d.lensSum > 0 ? `(${d.lens.join(" + ")}) × 2 = ${fx(d.lensBoth, 0)}` : "type the journal lengths"))}
          {res("Inside the hub (mm)", d.lensSum > 0 ? fx(d.insideBoth, 0) : "", "w-60", N("inside each side × 2", d.lensSum > 0 ? `${fx(d.insideEach, 0)} × 2 = ${fx(d.insideBoth, 0)} (${d.finished >= RULES.bigRollDia ? `roll ${RULES.bigRollDia}+ mm` : `roll under ${RULES.bigRollDia} mm`})` : ""))}
          {res("Shaft length (mm)", fx(d.shaftLen, 0), "w-60", N("journals + inside the hub", d.lensSum > 0 ? `${fx(d.lensBoth, 0)} + ${fx(d.insideBoth, 0)} = ${fx(d.shaftLen, 0)}` : n(v.shaftLen) ? "length from the roll line" : ""))}
          {res("Shaft weight (kg)", k.shaftKg > 0 ? fx(k.shaftKg) : "", "w-full max-w-xl", N(`dia² × ${PI} × ${STEEL_DENSITY} × length ÷ 4,000,000`, `${fx(d.shaftDia, 0)}² × ${PI} × ${STEEL_DENSITY} × ${fx(d.shaftLen, 0)} ÷ 4,000,000 = ${fx(k.shaftKg)}`))}
          {rate("Rs per kg", "shaftRate", "shaft", "", N("asked each time", `₹ ${fx(d.shaftRate, 0)} per kg`))}
          {res("Shaft cost (₹)", k.shaftAmt > 0 ? inr(k.shaftAmt) : "", "w-56", N("weight × rate", `${fx(k.shaftKg)} × ${fx(d.shaftRate, 0)} = ${inr(k.shaftAmt)}`))}
        </>, null, null)}

      {block("plain", "4", "Value addition on pipe + hub + shaft", `₹ ${inr(k.margin)}`,
        <>
          {box("Value addition %", "marginPct", "w-40")}
          {res("Value addition (₹)", inr(k.margin), "w-full max-w-xl", N("(pipe + hub + shaft) × value addition %", `(${inr(k.pipeAmt)} + ${inr(k.castingAmt)} + ${inr(k.shaftAmt)}) × ${v.marginPct || 0}% = ${inr(k.margin)}`))}
        </>, null, null)}

      {block("coat", "5", "Coating", `₹ ${inr(k.coatingAmt)}`,
        <>
          {res("Rate per sq cm (₹)", fx(coatRate.value, 2), "w-56", N(coatRate.where))}
          {rateRows && <div className="w-full"><RateRef rows={rateRows} /></div>}
          {res("Coating cost (₹)", inr(k.coatingAmt), "w-full max-w-xl", N("roller dia × face length × rate per sq cm ÷ 100", `${fx(d.finished, 0)} × ${fx(d.face, 0)} × ${fx(coatRate.value, 2)} ÷ 100 = ${inr(k.coatingAmt)}`))}
        </>, null, null)}

      {block("plain", "6", "Machining", `₹ ${inr(k.machining)}`,
        <>
          {box("Rs", "machining", "w-72", d.machiningTyped ? "" : d.machining ? inr(d.machining) : "", N("from the machining sheet, by roller dia", `roller dia ${fx(d.finished, 0)} → ${d.machiningHow}`))}
          {res("Machining cost (₹)", inr(k.machining), "w-56")}
          <div className="w-full"><SheetRef kind="machining" dia={d.finished} /></div>
        </>, null, null)}

      {block("plain", "7", "Extras, only if the client asked", `₹ ${inr(k.subs)}`,
        <>
          {box("Bearing housing (Rs)", "sub1", "w-44")}{box("Bracket (Rs)", "sub4", "w-44")}{box("Sleeve (Rs)", "sub2", "w-44")}{box("Locknut (Rs)", "sub3", "w-44")}
          {res("Extras (₹)", inr(k.subs), "w-44", N("fill a box only when the client asks, at the market rate"))}
        </>, null, null, false)}

      <div className="border-t-2 border-stone-300 bg-stone-100 px-3 py-3">
        <div className="flex items-baseline justify-between gap-3">
          <div className="text-[14px] font-bold text-stone-950">Price for one roll <span className="font-normal text-stone-900">· pipe + hub + shaft + value addition + coating + machining + extras</span></div>
          <div className="text-[18px] font-bold tabular-nums text-stone-950">₹ {inr(k.total)}</div>
        </div>
        <div className="mt-1 text-[12px] tabular-nums text-stone-950">{inr(k.pipeAmt)} + {inr(k.castingAmt)} + {inr(k.shaftAmt)} + {inr(k.margin)} + {inr(k.coatingAmt)} + {inr(k.machining)} + {inr(k.subs)}</div>
        {qty > 1 && <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-stone-300 pt-2"><div className="font-bold text-stone-950">For {qty} rolls <span className="font-normal text-stone-900">· before GST 18%</span></div><div className="text-[16px] font-bold tabular-nums text-stone-950">₹ {inr(k.total * qty)}</div></div>}
      </div>

      <div className="border-t border-stone-200 px-3 py-2">
        <button type="button" onClick={() => setRules(!rules)} className="text-[12px] font-semibold text-sky-800 underline">{rules ? "Hide" : "Show"} the rules used</button>
        <a href="/costing/rules" target="_blank" className="ml-4 text-[12px] font-semibold text-sky-800 underline">Open the rules page</a>
        {rules && (
          <div className="mt-2 grid gap-3 md:grid-cols-2">
            {RULE_POINTS.map((g) => (
              <div key={g.title}><div className="text-[12px] font-bold text-stone-950">{g.title}</div><ul className="ml-4 list-disc text-[12px] leading-relaxed text-stone-950">{g.points.map((p, i) => <li key={i}>{p}</li>)}</ul></div>
            ))}
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t border-stone-200 px-3 py-2">
        {footer}
        <span className="ml-auto text-[11.5px] text-stone-950">{missing.length ? <>Still to fill: <b>{missing.join(", ")}</b></> : <span className="text-emerald-800">Every input is filled.</span>}</span>
        <button type="button" onClick={copy} className="rounded-md border border-stone-300 bg-white px-2.5 py-1 text-[11.5px] font-semibold text-stone-900 hover:border-stone-600">{copied ? "Copied ✓" : "Copy a message for Mohit"}</button>
      </div>
    </div>
  );
}
