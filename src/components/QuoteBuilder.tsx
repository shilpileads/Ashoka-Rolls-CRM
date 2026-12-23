"use client";
import { useEffect, useMemo, useState } from "react";
import { coatingAmount, newRollCost, n } from "@/lib/costing";
import { reviewQuote, saveQuote } from "@/lib/actions";
import { btnCls, btnGhost, inputCls } from "@/components/ui";

type Rate = { id: number; work_type: string; section: string; roll_type: string; coating: string; thickness: string; hardness: string; min_rate: string; std_rate: string; rate_unit: string; dia_from: number | null; dia_to: number | null };
type Roll = { id: number; our_coating?: string | null; roll_type: string | null; coating: string | null; qty: number; dia: number | null; fl: number | null; shell_od: number | null; shell_thk: number | null; bearing_no: string | null; bearing_centre: number | null };
type Steel = { kind: string; label: string; rs_per_kg: number };
type Unit = { id: number; name: string; address: string; gst_no: string };

type Mode = "coating" | "repair" | "newroll" | "custom";
interface Line {
  key: number; mode: Mode; roll_id: number | null; description: string; qty: number;
  // coating / grinding
  work: string; dia: string; fl: string; rate: string; rateId: string;
  // repair / custom
  direct: string;
  // new roll
  pipeOd: string; pipeThk: string; pipeLen: string; pipeRate: string;
  castingKg: string; castingRate: string;
  shaftDia: string; shaftLen: string; shaftRate: string;
  machining: string; sub1: string; sub2: string; sub3: string; marginPct: string;
}

const blank = (key: number): Line => ({
  key, mode: "coating", roll_id: null, description: "", qty: 1, work: "Recoating", dia: "", fl: "", rate: "", rateId: "", direct: "",
  pipeOd: "", pipeThk: "", pipeLen: "", pipeRate: "", castingKg: "", castingRate: "", shaftDia: "", shaftLen: "", shaftRate: "",
  machining: "", sub1: "", sub2: "", sub3: "", marginPct: "40",
});

export interface BuilderProps {
  enquiryId: number; reviseOf: number | null; reviseNo: string | null;
  nextNumberPreview: string; prefix: string;
  rolls: Roll[]; rates: Rate[]; steel: Steel[]; units: Unit[];
  defaults: { quote_date?: string; extra_terms?: string; validity: string; delivery: string; rate_terms: string; payment_terms: string; gst: string; margin: string; attn: string; salutation: string; unit_id: number | null; billNames?: string[]; unitWhy?: string; addresses?: { label: string; place: string }[]; addressPlace?: string };
  prefill?: Line[] | null;
  mode?: "create" | "review";
  quoteId?: number;
  stored?: StoredLine[];
  note?: string;
  enquiryType?: string; workKind?: string;   // lets a new quotation fill itself from the enquiry
}

export interface StoredLine { description: string; qty: number; unit_price: number; roll_id: number | null; costing: Record<string, unknown> | null }

function fromStored(s: StoredLine, key: number): Line {
  const l = blank(key);
  l.description = s.description; l.qty = s.qty; l.roll_id = s.roll_id;
  const c = s.costing as Record<string, unknown> | null;
  if (c?.mode === "newroll" && c.inputs) {
    Object.assign(l, c.inputs as Partial<Line>, { key, mode: "newroll", description: s.description, qty: s.qty, roll_id: s.roll_id });
  } else if (c?.mode === "coating") {
    l.mode = "coating"; l.work = String(c.work ?? "Recoating"); l.dia = String(c.dia ?? ""); l.fl = String(c.fl ?? ""); l.rate = String(c.rate ?? "");
  } else {
    l.mode = c?.mode === "repair" ? "repair" : "custom"; l.direct = String(c?.direct ?? s.unit_price);
  }
  return l;
}

const rs = (v: number) => Math.round(v).toLocaleString("en-IN");
const f2 = (v: number) => v.toLocaleString("en-IN", { maximumFractionDigits: 2 });

function Breakdown({ l, rates }: { l: Line; rates: Rate[] }) {
  const pr = priceOf(l);
  if (l.mode === "newroll") {
    const c = pr.detail as ReturnType<typeof newRollCost>;
    const rows: [string, string, string][] = [
      ["Pipe (shell)", `(OD ${n(l.pipeOd)} − T ${n(l.pipeThk)}) × T ${n(l.pipeThk)} × 3.14 × 7.8 × L ${n(l.pipeLen)} ÷ 1,000,000 = ${f2(c.pipeKg)} kg × Rs ${n(l.pipeRate)}/kg`, rs(c.pipeAmt)],
      ["Casting / hub", `${n(l.castingKg)} kg × Rs ${n(l.castingRate)}/kg`, rs(c.castingAmt)],
      ["Shaft", `D ${n(l.shaftDia)}² × 3.14 × 7.8 × L ${n(l.shaftLen)} ÷ 4,000,000 = ${f2(c.shaftKg)} kg × Rs ${n(l.shaftRate)}/kg`, rs(c.shaftAmt)],
      ["Coating", `Dia ${n(l.dia)} × FL ${n(l.fl)} × Rs ${n(l.rate)}/sq cm ÷ 100`, rs(c.coatingAmt)],
      ["Machining", "lump sum", rs(c.machining)],
      ["Sub-items 1-3", `${rs(n(l.sub1))} + ${rs(n(l.sub2))} + ${rs(n(l.sub3))}`, rs(c.subs)],
      [`Value addition ${n(l.marginPct)}%`, `(pipe + casting + shaft = ${rs(c.pipeAmt + c.castingAmt + c.shaftAmt)}) × ${n(l.marginPct)}% — not on coating / machining`, rs(c.margin)],
    ];
    return (
      <table className="mt-2 w-full text-[11px]">
        <tbody>
          {rows.map(([a, b, v]) => (<tr key={a} className="border-t border-stone-100"><td className="py-1 pr-2 font-medium whitespace-nowrap">{a}</td><td className="py-1 pr-2 font-mono text-stone-600">{b}</td><td className="py-1 text-right font-mono">₹ {v}</td></tr>))}
          <tr className="border-t-2 border-stone-300"><td className="py-1 font-semibold">Unit price</td><td /><td className="py-1 text-right font-mono font-semibold">₹ {rs(c.total)}</td></tr>
        </tbody>
      </table>
    );
  }
  if (l.mode === "coating") {
    const r = rates.find((x) => String(x.id) === l.rateId);
    const min = r ? parseFloat(r.min_rate) : null;
    const std = r ? parseFloat(r.std_rate) : null;
    const below = min !== null && n(l.rate) < min;
    void pr; void std;
    return below ? <div className="mt-2 text-[11px] font-semibold text-red-600">This rate is below your rate-card minimum ({min}).</div> : null;
  }
  return <div className="mt-2 text-[11px] font-mono text-stone-600">Direct price entered: ₹ {rs(pr.unit)} per unit</div>;
}

function priceOf(l: Line): { unit: number; detail: unknown } {
  if (l.mode === "coating") {
    const amt = coatingAmount(n(l.dia), n(l.fl), n(l.rate));
    return { unit: Math.round(amt), detail: { mode: "coating", work: l.work, dia: n(l.dia), fl: n(l.fl), rate: n(l.rate), amount: amt } };
  }
  if (l.mode === "newroll") {
    const c = newRollCost({
      pipeOd: n(l.pipeOd), pipeThk: n(l.pipeThk), pipeLen: n(l.pipeLen), pipeRate: n(l.pipeRate),
      castingKg: n(l.castingKg), castingRate: n(l.castingRate),
      shaftDia: n(l.shaftDia), shaftLen: n(l.shaftLen), shaftRate: n(l.shaftRate),
      coatDia: n(l.dia), coatFl: n(l.fl), coatRate: n(l.rate),
      machining: n(l.machining), sub1: n(l.sub1), sub2: n(l.sub2), sub3: n(l.sub3), marginPct: n(l.marginPct),
    });
    return { unit: Math.round(c.total), detail: { mode: "newroll", ...c, inputs: l } };
  }
  return { unit: Math.round(n(l.direct)), detail: { mode: l.mode, direct: n(l.direct) } };
}

const inr = (v: number) => "₹ " + Math.round(v).toLocaleString("en-IN");

/** One quotation line per roll on the enquiry, with the rate-card rate that fits: same roller, our coating (else the client's), the diameter, and the kind of work. */
function autoLines(p: BuilderProps): Line[] {
  const same = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && a.toLowerCase().replace(/[^a-z0-9]/g, "") === b.toLowerCase().replace(/[^a-z0-9]/g, "");
  const newRoll = p.enquiryType === "new_roll";
  const work = /grind/i.test(p.workKind ?? "") && !/coat/i.test(p.workKind ?? "") ? "Grinding" : "Recoating";
  return p.rolls.map((r, i) => {
    const l = blank(i + 1);
    l.roll_id = r.id; l.qty = r.qty || 1; l.dia = String(r.dia ?? ""); l.fl = String(r.fl ?? ""); l.pipeOd = String(r.shell_od ?? ""); l.pipeThk = String(r.shell_thk ?? "");
    l.mode = newRoll ? "newroll" : "coating"; l.work = work;
    const coat = r.our_coating || r.coating;
    const cands = p.rates.filter((x) => same(x.roll_type, r.roll_type) && (newRoll || x.work_type === work));
    const dia = r.dia ?? 0;
    const best = cands.find((x) => same(x.coating, coat) && (!dia || ((x.dia_from ?? 0) <= dia && dia <= (x.dia_to ?? 1e9)))) ?? cands.find((x) => same(x.coating, coat)) ?? cands.find((x) => !dia || ((x.dia_from ?? 0) <= dia && dia <= (x.dia_to ?? 1e9))) ?? cands[0];
    if (best && !newRoll) { l.rateId = String(best.id); l.rate = best.std_rate; l.work = best.work_type; }
    if (best && newRoll) { l.rate = best.std_rate; }
    const cname = best && best.coating !== "NA" ? best.coating : coat;
    l.description = newRoll
      ? [r.roll_type ? `New ${r.roll_type}` : "New roll", cname ? `with ${cname} coating` : "", r.dia ? `Complete to Size : Dia ${r.dia} X ${r.fl ?? ""} mm FL.` : ""].filter(Boolean).join(" ")
      : `${l.work === "Grinding" ? "Grinding of" : "Re-Coating of"} ${r.roll_type ?? "roll"}${cname ? " with " + cname + " Coating" : ""}${r.dia ? ` Complete to Size : Dia ${r.dia} X ${r.fl ?? "…"} mm FL.` : ""}`;
    return l;
  });
}

/** A term with the wordings you actually use as a dropdown, the most used first; "Type my own" for anything else. */
function TermPick({ name, label, options, value }: { name: string; label: string; options: string[]; value: string }) {
  const known = options.includes(value);
  const [sel, setSel] = useState(known ? value : "__own__");
  const [own, setOwn] = useState(known ? "" : value);
  return (
    <label className="block text-xs font-medium text-stone-600"><span className="mb-1 block">{label}</span>
      <input type="hidden" name={name} value={sel === "__own__" ? own : sel} />
      <select value={sel} onChange={(e) => setSel(e.target.value)} className={inputCls}>
        {options.map((o, i) => <option key={o} value={o}>{o}{i === 0 ? "  (usual)" : ""}</option>)}
        <option value="__own__">Type my own…</option>
      </select>
      {sel === "__own__" && <input value={own} onChange={(e) => setOwn(e.target.value)} placeholder={label} className={inputCls + " mt-1"} />}
    </label>
  );
}

export default function QuoteBuilder(p: BuilderProps) {
  const [lines, setLines] = useState<Line[]>(p.stored?.length ? p.stored.map((x, i) => fromStored(x, i + 1)) : p.prefill?.length ? p.prefill : p.rolls.length && p.mode !== "review" ? autoLines(p) : [blank(1)]);
  const review = p.mode === "review";
  const [unitId, setUnitId] = useState<number | null>(p.defaults.unit_id);
  // quote number: the prefix picks the series, the number is auto-picked from it but can be typed over
  const [prefix, setPrefix] = useState(p.prefix);
  const firstSeq = p.nextNumberPreview.match(/(\d+)$/)?.[1] ?? "";
  const [seq, setSeq] = useState(firstSeq);
  const [auto, setAuto] = useState<{ n: number; next: string; last: string | null; lastWho: string | null } | null>(null);
  const [seqTouched, setSeqTouched] = useState(false);
  useEffect(() => {
    if (p.reviseOf || p.mode === "review") return;
    const t = setTimeout(() => {
      fetch(`/api/quote-next?prefix=${encodeURIComponent(prefix.trim())}`).then((r) => r.json()).then((d) => {
        if (d?.n) { setAuto(d); if (!seqTouched) setSeq(String(d.n).padStart(3, "0")); } else setAuto(null);
      }).catch(() => setAuto(null));
    }, 300);
    return () => clearTimeout(t);
  }, [prefix, seqTouched, p.reviseOf, p.mode]);
  const [gst, setGst] = useState(p.defaults.gst);
  const totals = useMemo(() => {
    const sub = lines.reduce((a, l) => a + priceOf(l).unit * l.qty, 0);
    return { sub, gst: (sub * n(gst)) / 100 };
  }, [lines, gst]);

  const set = (key: number, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const nextKey = () => Math.max(0, ...lines.map((l) => l.key)) + 1;

  const addFromRoll = (rollId: string) => {
    const r = p.rolls.find((x) => String(x.id) === rollId);
    if (!r) return;
    const nl = blank(nextKey());
    nl.roll_id = r.id; nl.qty = r.qty || 1; nl.dia = String(r.dia ?? ""); nl.fl = String(r.fl ?? "");
    nl.pipeOd = String(r.shell_od ?? ""); nl.pipeThk = String(r.shell_thk ?? "");
    nl.description = [r.roll_type, r.coating ? `with ${r.coating} coating` : "", r.dia ? `Dia ${r.dia} X ${r.fl ?? ""} mm FL.` : ""].filter(Boolean).join(" ");
    setLines((ls) => [...ls.filter((l) => l.dia || l.description || l.direct), nl]);
  };

  const pickRate = (l: Line, id: string) => {
    const r = p.rates.find((x) => String(x.id) === id);
    if (!r) return set(l.key, { rateId: "" });
    set(l.key, { rateId: id, rate: r.std_rate, work: r.work_type,
      description: l.description || `${r.work_type === "Grinding" ? "Grinding of" : "Re-Coating of"} ${r.roll_type}${r.coating !== "NA" ? " with " + r.coating + " Coating" : ""} Complete to Size : Dia ${l.dia || "…"} X ${l.fl || "…"} mm FL.` });
  };

  const steel = (kind: string) => p.steel.filter((s) => s.kind === kind);
  const linesJson = JSON.stringify(
    lines.map((l) => {
      const pr = priceOf(l);
      return { description: l.description || "(no description)", qty: l.qty, unit_price: pr.unit, roll_id: l.roll_id, costing: pr.detail };
    }),
  );

  return (
    <form action={review ? reviewQuote : saveQuote} className="space-y-4">
      {review && <input type="hidden" name="id" value={p.quoteId} />}
      <input type="hidden" name="enquiry_id" value={p.enquiryId} />
      {p.reviseOf && <input type="hidden" name="revise_of" value={p.reviseOf} />}
      <input type="hidden" name="lines" value={linesJson} />

      <section className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-sm font-semibold text-stone-700">Quotation header</h2>
        <div className="grid gap-3 md:grid-cols-4">
          {review ? (
            <div className="md:col-span-2 text-sm">
              <div className="text-xs font-medium text-stone-600">Quotation under review</div>
              <div className="mt-1 rounded-md bg-stone-100 px-2.5 py-1.5 font-medium">{p.reviseNo}</div>
            </div>
          ) : p.reviseOf ? (
            <div className="md:col-span-2 text-sm">
              <div className="text-xs font-medium text-stone-600">Revising</div>
              <div className="mt-1 rounded-md bg-stone-100 px-2.5 py-1.5 font-medium">{p.reviseNo} <span className="font-normal text-stone-500">(number is kept, revision +1)</span></div>
            </div>
          ) : (
            <label className="md:col-span-2 block text-xs font-medium text-stone-600">
              <span className="mb-1 block">Quote number: series, then number</span>
              <div className="flex items-center gap-2">
                <input name="prefix" value={prefix} onChange={(e) => setPrefix(e.target.value)} className={inputCls} />
                <input name="quote_seq" value={seq} onChange={(e) => { setSeq(e.target.value.replace(/\D/g, "")); setSeqTouched(true); }} inputMode="numeric" className={inputCls + " !w-20 text-center font-semibold"} />
                {seqTouched && auto && <button type="button" onClick={() => { setSeqTouched(false); setSeq(String(auto.n).padStart(3, "0")); }} className="whitespace-nowrap rounded border border-stone-200 px-2 py-1.5 text-xs hover:bg-stone-50">Auto: {String(auto.n).padStart(3, "0")}</button>}
              </div>
              <span className="mt-1 block text-[11px] font-normal text-stone-500">Will be saved as <b>{prefix}{seq}</b>.{auto?.last ? ` Last used in this series: ${auto.last.split("/").pop()}${auto.lastWho ? ` (${auto.lastWho})` : ""}.` : ""} Type a number to override.</span>
            </label>
          )}
          <label className="block text-xs font-medium text-stone-600"><span className="mb-1 block">Date</span>
            <input type="date" name="quote_date" defaultValue={p.defaults.quote_date ?? new Date().toISOString().slice(0, 10)} className={inputCls} /></label>
          <label className="block text-xs font-medium text-stone-600"><span className="mb-1 block">Quoted from unit</span>
            <select name="unit_id" value={unitId ?? ""} onChange={(e) => setUnitId(parseInt(e.target.value, 10) || null)} className={inputCls}>{p.units.map((u) => <option key={u.id} value={u.id}>{u.name} — GST {u.gst_no}</option>)}</select>
            {p.defaults.unitWhy ? <span className="mt-1 block text-[11px] font-normal text-stone-500">Suggested because {p.defaults.unitWhy}.</span> : null}</label>
          {(p.defaults.addresses?.length ?? 0) > 0 ? (
            <label className="block text-xs font-medium text-stone-600 md:col-span-2"><span className="mb-1 block">Address (the town prints under the company name)</span>
              <select name="bill_to_place" defaultValue={p.defaults.addressPlace ?? ""} className={inputCls}>
                {p.defaults.addresses!.map((a) => <option key={a.label} value={a.place}>{a.label}{a.place ? "" : " (no town)"}</option>)}
              </select></label>
          ) : (
            <label className="block text-xs font-medium text-stone-600"><span className="mb-1 block">Town (prints under the company name)</span>
              <input name="bill_to_place" placeholder="e.g. Saharanpur – (U.P)" className={inputCls} /></label>
          )}
          {(p.defaults.billNames?.length ?? 0) > 1 && (
            <label className="block text-xs font-medium text-stone-600"><span className="mb-1 block">Quote to (company name on the PDF)</span>
              <select name="bill_to_name" defaultValue={p.defaults.billNames![0]} className={inputCls}>{p.defaults.billNames!.map((n) => <option key={n}>{n}</option>)}</select></label>
          )}
          <label className="block text-xs font-medium text-stone-600"><span className="mb-1 block">Kind attn.</span>
            <input name="attn" defaultValue={p.defaults.attn} className={inputCls} /></label>
          <label className="block text-xs font-medium text-stone-600"><span className="mb-1 block">Salutation</span>
            <input name="salutation" defaultValue={p.defaults.salutation} className={inputCls} /></label>
          <label className="block text-xs font-medium text-stone-600"><span className="mb-1 block">GST %</span>
            <input name="gst_pct" value={gst} onChange={(e) => setGst(e.target.value)} className={inputCls} /></label>
          {p.reviseOf && (
            <label className="md:col-span-2 block text-xs font-medium text-stone-600"><span className="mb-1 block">Revision reason</span>
              <input name="revision_reason" placeholder="e.g. shell thickness changed to 24 mm" className={inputCls} /></label>
          )}
        </div>
      </section>

      <section className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-stone-700">Items</h2>
          <div className="flex gap-2">
            <select className={inputCls + " !w-auto"} value="" onChange={(e) => addFromRoll(e.target.value)}>
              <option value="">+ Add from enquiry roll…</option>
              {p.rolls.map((r) => <option key={r.id} value={r.id}>{r.roll_type ?? "Roll"} {r.dia ? `Ø${r.dia}×${r.fl ?? ""}` : ""}</option>)}
            </select>
            <button type="button" className={btnGhost} onClick={() => setLines((ls) => [...ls, blank(nextKey())])}>+ Blank line</button>
          </div>
        </div>

        <div className="space-y-4">
          {lines.map((l, idx) => {
            const pr = priceOf(l);
            const cost = l.mode === "newroll" ? (pr.detail as ReturnType<typeof newRollCost>) : null;
            const matching = p.rates.filter((r) => (l.work === "Repair" ? r.work_type === "Repair" : r.work_type === l.work));
            return (
              <div key={l.key} className="rounded-lg border border-stone-200 p-3">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold">#{idx + 1}</span>
                  <select value={l.mode} onChange={(e) => set(l.key, { mode: e.target.value as Mode })} className={inputCls + " !w-auto"}>
                    <option value="coating">Recoating / Grinding (Dia × FL × rate)</option>
                    <option value="repair">Repair (flat)</option>
                    <option value="newroll">New roll (cost build-up)</option>
                    <option value="custom">Direct price</option>
                  </select>
                  <label className="ml-auto flex items-center gap-1 text-xs">Qty <input type="number" min={1} value={l.qty} onChange={(e) => set(l.key, { qty: parseInt(e.target.value) || 1 })} className={inputCls + " !w-16"} /></label>
                  {lines.length > 1 && <button type="button" className="text-xs text-red-600" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}>Remove</button>}
                </div>

                <textarea value={l.description} onChange={(e) => set(l.key, { description: e.target.value })} rows={2} placeholder="Description shown on the quotation" className={inputCls} />

                {(l.mode === "coating" || l.mode === "newroll") && (
                  <div className="mt-2 grid gap-2 md:grid-cols-6">
                    {l.mode === "coating" && (
                      <label className="block text-[11px] font-medium text-stone-500 md:col-span-2">Roller and coating (your rate card)
                        <select value={l.rateId} onChange={(e) => pickRate(l, e.target.value)} className={inputCls + " mt-0.5"}>
                          <option value="">Pick from rate card…</option>
                          {["Recoating", "Grinding"].map((w) => (
                            <optgroup key={w} label={w}>{p.rates.filter((r) => r.work_type === w).map((r) => <option key={r.id} value={r.id}>{r.roll_type}{r.coating && r.coating !== "NA" ? ` · ${r.coating}` : ""}</option>)}</optgroup>
                          ))}
                        </select>
                      </label>
                    )}
                    <label className="block text-[11px] font-medium text-stone-500">Diameter (mm)
                      <input value={l.dia} onChange={(e) => set(l.key, { dia: e.target.value })} className={inputCls + " mt-0.5"} /></label>
                    <label className="block text-[11px] font-medium text-stone-500">Face length (mm)
                      <input value={l.fl} onChange={(e) => set(l.key, { fl: e.target.value })} className={inputCls + " mt-0.5"} /></label>
                    {l.mode === "coating" ? (() => {
                      const r = p.rates.find((x) => String(x.id) === l.rateId);
                      const min = r ? r.min_rate : "", std = r ? r.std_rate : "";
                      const which = r && l.rate === min ? "min" : r && l.rate === std ? "std" : "manual";
                      return (
                        <div className="grid grid-cols-2 gap-2 md:col-span-2">
                          <label className="block text-[11px] font-medium text-stone-500">Rate
                            <select value={which} disabled={!r} onChange={(e) => { if (e.target.value === "min") set(l.key, { rate: min }); else if (e.target.value === "std") set(l.key, { rate: std }); }} className={inputCls + " mt-0.5"}>
                              {r ? <><option value="min">Minimum ₹{min}</option><option value="std">Standard ₹{std}</option><option value="manual">Manual</option></> : <option value="manual">Manual</option>}
                            </select></label>
                          <label className="block text-[11px] font-medium text-stone-500">₹ per sq cm (type to change)
                            <input value={l.rate} onChange={(e) => set(l.key, { rate: e.target.value })} className={inputCls + " mt-0.5"} /></label>
                        </div>
                      );
                    })() : (
                      <label className="block text-[11px] font-medium text-stone-500">Coating rate ₹ per sq cm
                        <input value={l.rate} onChange={(e) => set(l.key, { rate: e.target.value })} className={inputCls + " mt-0.5"} /></label>
                    )}
                  </div>
                )}

                {l.mode === "repair" && (
                  <div className="mt-2 grid gap-2 md:grid-cols-3">
                    <select value={l.rateId} onChange={(e) => { const r = p.rates.find((x) => String(x.id) === e.target.value); set(l.key, { rateId: e.target.value, direct: r ? String(parseFloat(r.std_rate)) : "" }); }} className={inputCls + " md:col-span-2"}>
                      <option value="">Repair rate card (std per side)…</option>
                      {p.rates.filter((r) => r.work_type === "Repair").map((r) => <option key={r.id} value={r.id}>{r.coating} · {r.roll_type} (Std {r.std_rate} {r.rate_unit})</option>)}
                    </select>
                    <input placeholder="Price per unit (Rs)" value={l.direct} onChange={(e) => set(l.key, { direct: e.target.value })} className={inputCls} />
                  </div>
                )}

                {l.mode === "custom" && (
                  <div className="mt-2"><input placeholder="Final price per unit (Rs)" value={l.direct} onChange={(e) => set(l.key, { direct: e.target.value })} className={inputCls + " md:w-64"} /></div>
                )}

                {l.mode === "newroll" && (
                  <div className="mt-3 grid gap-3 text-xs md:grid-cols-3">
                    <fieldset className="rounded-md bg-stone-50 p-2"><legend className="px-1 font-semibold">Pipe (shell)</legend>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input placeholder="OD mm" value={l.pipeOd} onChange={(e) => set(l.key, { pipeOd: e.target.value })} className={inputCls} />
                        <input placeholder="Thickness mm" value={l.pipeThk} onChange={(e) => set(l.key, { pipeThk: e.target.value })} className={inputCls} />
                        <input placeholder="Length mm" value={l.pipeLen} onChange={(e) => set(l.key, { pipeLen: e.target.value })} className={inputCls} />
                        <select value={l.pipeRate} onChange={(e) => set(l.key, { pipeRate: e.target.value })} className={inputCls}><option value="">Rs/kg…</option>{steel("pipe").map((s) => <option key={s.label} value={s.rs_per_kg}>{s.label}</option>)}</select>
                      </div>
                      <div className="mt-1 text-stone-500">{cost ? `${cost.pipeKg.toFixed(1)} kg → ${inr(cost.pipeAmt)}` : ""}</div>
                    </fieldset>
                    <fieldset className="rounded-md bg-stone-50 p-2"><legend className="px-1 font-semibold">Casting / hub</legend>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input placeholder="Weight kg" value={l.castingKg} onChange={(e) => set(l.key, { castingKg: e.target.value })} className={inputCls} />
                        <select value={l.castingRate} onChange={(e) => set(l.key, { castingRate: e.target.value })} className={inputCls}><option value="">Rs/kg…</option>{steel("casting").map((s) => <option key={s.label} value={s.rs_per_kg}>{s.label}</option>)}</select>
                      </div>
                      <div className="mt-1 text-stone-500">{cost ? inr(cost.castingAmt) : ""}</div>
                    </fieldset>
                    <fieldset className="rounded-md bg-stone-50 p-2"><legend className="px-1 font-semibold">Shaft</legend>
                      <div className="grid grid-cols-2 gap-1.5">
                        <input placeholder="Dia mm" value={l.shaftDia} onChange={(e) => set(l.key, { shaftDia: e.target.value })} className={inputCls} />
                        <input placeholder="Length mm" value={l.shaftLen} onChange={(e) => set(l.key, { shaftLen: e.target.value })} className={inputCls} />
                        <select value={l.shaftRate} onChange={(e) => set(l.key, { shaftRate: e.target.value })} className={inputCls + " col-span-2"}><option value="">Rs/kg…</option>{steel("shaft").map((s) => <option key={s.label} value={s.rs_per_kg}>{s.label}</option>)}</select>
                      </div>
                      <div className="mt-1 text-stone-500">{cost ? `${cost.shaftKg.toFixed(1)} kg → ${inr(cost.shaftAmt)}` : ""}</div>
                    </fieldset>
                    <div className="grid grid-cols-4 gap-1.5 md:col-span-3">
                      <input placeholder="Machining Rs" value={l.machining} onChange={(e) => set(l.key, { machining: e.target.value })} className={inputCls} />
                      <input placeholder="Sub-item 1 Rs" value={l.sub1} onChange={(e) => set(l.key, { sub1: e.target.value })} className={inputCls} />
                      <input placeholder="Sub-item 2 Rs" value={l.sub2} onChange={(e) => set(l.key, { sub2: e.target.value })} className={inputCls} />
                      <input placeholder="Sub-item 3 Rs" value={l.sub3} onChange={(e) => set(l.key, { sub3: e.target.value })} className={inputCls} />
                    </div>
                    <div className="flex items-center gap-2 md:col-span-3">
                      <label>Value addition %<input value={l.marginPct} onChange={(e) => set(l.key, { marginPct: e.target.value })} className={inputCls + " ml-2 !w-20"} /></label>
                      {cost && <span className="text-stone-500">Coating {inr(cost.coatingAmt)} · Value addition {inr(cost.margin)} (on pipe + casting + shaft)</span>}
                    </div>
                  </div>
                )}

                {l.mode === "coating" || l.mode === "custom" || l.mode === "repair" ? (
                  <Breakdown l={l} rates={p.rates} />
                ) : (
                  <details open={review} className="mt-2 rounded-md bg-stone-50 p-2">
                    <summary className="cursor-pointer text-xs font-medium text-stone-600">How this price was worked out</summary>
                    <Breakdown l={l} rates={p.rates} />
                  </details>
                )}

                <div className="mt-2 flex items-baseline justify-end gap-3 text-sm">
                  {l.mode === "coating" && <span className="text-[11px] text-stone-400">Dia × FL × rate ÷ 100</span>}
                  <span className="text-stone-500">Price each (as printed)</span>
                  <b className="text-base">{inr(pr.unit)}</b>
                </div>
              </div>
            );
          })}
        </div>

        <p className="mt-3 text-right text-[12px] text-stone-500">The quotation shows a price against each line and no total. GST {gst}% is printed as &ldquo;GST : {gst}% Extra&rdquo; in the terms.</p>
      </section>

      <section className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
        <h2 className="mb-3 text-sm font-semibold text-stone-700">Terms & conditions</h2>
        <div className="grid gap-3 md:grid-cols-2">
          {(() => {
            const recoat = p.enquiryType !== "new_roll" && !lines.some((l) => l.mode === "newroll");
            const uname = p.units.find((u) => u.id === unitId)?.name ?? "";
            const place = /ghaziabad/i.test(uname) ? "Ghaziabad" : /kheda|ahmedabad/i.test(uname) ? "Ahmedabad" : "";
            const rateOpts = [place ? `Ex- Our Works, ${place} and Taxes, Packing & Freight Extra.` : "Ex- Our Works, Taxes, Packing & Freight Extra.", "Ex- Our Works, Taxes, Packing & Freight Extra.", "Ex- Our Works and Freight Charge & Packing Charge Extra"].filter((x, i, a) => a.indexOf(x) === i);
            const deliveryOpts = recoat ? ["At earliest", "10-12 Weeks."] : ["10-12 Weeks.", "At earliest", "180 Days"];
            const payOpts = recoat ? ["100% against P.I.", "50% advance & balance against P.I.", "50% against P.O. & balance against P.I."] : ["50% advance & balance against P.I.", "100% against P.I.", "50% against P.O. & balance against P.I.", "40% advance & balance against P.I."];
            const k = `${recoat}-${place}`;
            const keep = (v: string, opts: string[]) => (review && v ? v : opts[0]);
            return (<>
              <TermPick key={"v" + k} name="validity" label="Validity" options={["15 Days."]} value={keep(p.defaults.validity, ["15 Days."])} />
              <TermPick key={"d" + k} name="delivery" label="Delivery" options={deliveryOpts} value={keep(p.defaults.delivery, deliveryOpts)} />
              <TermPick key={"r" + k} name="rate_terms" label="Rate / price basis" options={rateOpts} value={keep(p.defaults.rate_terms, rateOpts)} />
              <TermPick key={"p" + k} name="payment_terms" label="Payment terms" options={payOpts} value={keep(p.defaults.payment_terms, payOpts)} />
            </>);
          })()}
          <label className="block text-xs font-medium text-stone-600 md:col-span-2"><span className="mb-1 block">Extra terms / notes (test certificates, guarantee…)</span><textarea name="extra_terms" rows={2} defaultValue={p.defaults.extra_terms ?? ""} className={inputCls} /></label>
        </div>
      </section>

      {review ? (
        <section className="rounded-xl border border-red-200 bg-red-50 p-4">
          <h2 className="mb-2 text-sm font-semibold text-red-800">Approver decision</h2>
          <textarea name="note" rows={2} defaultValue={p.note ?? ""} placeholder="Note to the sales manager (reason for change / rejection)" className={inputCls} />
          <div className="mt-3 flex flex-wrap gap-2">
            <button name="decision" value="approve" className={btnCls}>Approve{"  "}(with any edits above)</button>
            <button name="decision" value="send_back" className={btnGhost}>Send back with changes</button>
            <button name="decision" value="reject" className={btnGhost}>Reject</button>
          </div>
        </section>
      ) : (
        <button className={btnCls}>{p.reviseOf ? "Save revised quotation" : "Save quotation"}</button>
      )}
    </form>
  );
}
