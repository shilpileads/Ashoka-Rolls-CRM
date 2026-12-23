"use client";
import { useMemo, useRef, useState } from "react";
import { PI, STEEL_DENSITY, n, pipeWeight, shaftWeight } from "@/lib/costing";

type Steel = { kind: string; label: string; rs_per_kg: number };
type Rate = { id: number; work_type: string; roll_type: string; coating: string; min_rate: string; std_rate: string };
type F = Record<string, string>;

const EMPTY: F = {
  roller: "", qty: "1", od: "", thk: "", dia: "", fl: "", oal: "", pipeLen: "", pipeRate: "",
  castingKg: "", castingRate: "", shaftDia: "", shaftLen: "", shaftRate: "", coatRate: "", coating: "Ebonite",
  machining: "", sub1: "", sub2: "", sub3: "", subName1: "Bearing", subName2: "Adapter sleeve", subName3: "Locknut", marginPct: "40", bearingNo: "",
};

const inr = (v: number) => Math.round(v).toLocaleString("en-IN");
const fx = (v: number, d = 1) => (Number.isFinite(v) ? v.toLocaleString("en-IN", { maximumFractionDigits: d, minimumFractionDigits: d }) : "0");
const cell = "w-24 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-right text-[13px] text-stone-950 placeholder:text-stone-700 tabular-nums focus:border-red-500 focus:outline-none";

/** The new-roll costing sheet, laid out like a spreadsheet: yellow boxes are what goes in, grey is the formula with the real numbers put in, bold is the result. */
export default function NewRollCosting({ steel, rates }: { steel: Steel[]; rates: Rate[] }) {
  const [f, setF] = useState<F>(EMPTY);
  const [touchedLen, setTouchedLen] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: number; company: string; subject: string | null; d: string | null }[]>([]);
  const [copied, setCopied] = useState(false);
  const pick = useRef<HTMLInputElement>(null);
  const set = (k: string, v: string) => setF((p) => ({ ...p, [k]: v }));

  const c = useMemo(() => {
    const od = n(f.od), thk = n(f.thk), len = n(f.pipeLen) || n(f.fl);
    const pipeKg = pipeWeight(od, thk, len), pipeAmt = pipeKg * n(f.pipeRate);
    const castAmt = n(f.castingKg) * n(f.castingRate);
    const shKg = shaftWeight(n(f.shaftDia), n(f.shaftLen)), shAmt = shKg * n(f.shaftRate);
    const base = pipeAmt + castAmt + shAmt;
    const margin = (base * n(f.marginPct)) / 100;
    const coat = (n(f.dia) * n(f.fl) * n(f.coatRate)) / 100;
    const subs = n(f.sub1) + n(f.sub2) + n(f.sub3);
    const total = base + margin + coat + n(f.machining) + subs;
    return { od, thk, len, pipeKg, pipeAmt, castAmt, shKg, shAmt, base, margin, coat, subs, total, grand: total * Math.max(1, Math.round(n(f.qty)) || 1) };
  }, [f]);

  const missing: string[] = [];
  if (!n(f.od)) missing.push("shell outer dia"); if (!n(f.thk)) missing.push("shell thickness"); if (!n(f.fl)) missing.push("face length"); if (!n(f.dia)) missing.push("finished dia");
  if (!n(f.pipeRate)) missing.push("pipe Rs/kg"); if (!n(f.castingKg) && !n(f.shaftDia)) missing.push("hub weight kg (or shaft size)"); if (n(f.castingKg) && !n(f.castingRate)) missing.push("hub Rs/kg");
  if (!n(f.coatRate)) missing.push("coating rate per sq cm"); if (!n(f.machining)) missing.push("machining Rs");

  const readDrawing = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true); setMsg("Reading the drawing…");
    try {
      const fd = new FormData(); fd.append("files", list[0]);
      const up = await (await fetch("/api/draft/upload", { method: "POST", body: fd })).json();
      const path = up.files?.[0]?.path as string | undefined;
      if (!path) throw new Error("Could not keep the drawing.");
      const r = await (await fetch("/api/drawing/read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path }) })).json();
      if (r.error) throw new Error(r.error);
      const v = (r.rolls?.[0]?.values ?? r.values ?? {}) as Record<string, string | number | null>;
      const g = (k: string) => (v[k] === null || v[k] === undefined ? "" : String(v[k]));
      setF((p) => ({ ...p, roller: g("roller_type") || p.roller, qty: g("quantity") || p.qty, od: g("shell_od") || p.od, thk: g("shell_thk") || p.thk, dia: g("dia") || p.dia, fl: g("fl") || p.fl, oal: g("oal") || p.oal,
        shaftDia: g("shaft_od") || p.shaftDia, shaftLen: g("shaft_len") || p.shaftLen, bearingNo: g("bearing_no") || p.bearingNo }));
      setMsg(`Filled what the drawing shows${r.rolls?.[0]?.unsure?.length ? ` (check: ${r.rolls[0].unsure.join(", ")})` : ""}${r.notes ? `. ${r.notes}` : ""}. The yellow boxes still empty are what the drawing does not give.`);
    } catch (e) { setMsg((e as Error).message); } finally { setBusy(false); if (pick.current) pick.current.value = ""; }
  };

  const search = async (t: string) => {
    setQ(t);
    if (t.trim().length < 2) { setHits([]); return; }
    const j = await (await fetch(`/api/enquiry-search?q=${encodeURIComponent(t)}`)).json();
    setHits(j.rows ?? []);
  };
  const toQuotation = (id: number) => {
    const payload = btoa(unescape(encodeURIComponent(JSON.stringify(f))));
    window.location.href = `/enquiries/${id}/quote?newroll=${encodeURIComponent(payload)}`;
  };

  const forMohit = () => {
    const t = `Roll: ${f.roller || "new roll"} · shell ${f.od || "?"} × ${f.thk || "?"} thk · finished ${f.dia || "?"} · face ${f.fl || "?"} · bearing ${f.bearingNo || "?"}\nStill needed from you: ${missing.length ? missing.join(", ") : "nothing"}.\nFormula: pipe (OD−thk)×thk×3.14×7.8×length÷10^6 kg × Rs/kg + hub kg × Rs/kg + shaft dia²×3.14×7.8×length÷4×10^6 kg × Rs/kg; margin ${f.marginPct}% on those three; plus coating dia×FL×rate÷100, machining, other items.`;
    void navigator.clipboard.writeText(t); setCopied(true); setTimeout(() => setCopied(false), 2000);
  };

  const input = (k: string, w = "") => <input value={f[k]} onChange={(e) => set(k, e.target.value)} className={`${cell} ${w}`} inputMode="decimal" />;
  const row = (no: string, item: string, inputs: React.ReactNode, formula: React.ReactNode, result: React.ReactNode, strong = false) => (
    <tr className={`border-t border-stone-200 align-top ${strong ? "bg-stone-100 font-bold" : ""}`}>
      <td className="w-8 px-2 py-2 text-stone-800">{no}</td>
      <td className="w-44 px-2 py-2 font-semibold text-stone-900">{item}</td>
      <td className="px-2 py-2"><div className="flex flex-wrap items-end gap-2">{inputs}</div></td>
      <td className="px-2 py-2 text-[12px] leading-snug text-stone-950">{formula}</td>
      <td className="w-40 whitespace-nowrap px-2 py-2 text-right tabular-nums text-stone-950">{result}</td>
    </tr>
  );
  const lab = (t: string, node: React.ReactNode) => <label className="text-[10.5px] font-medium text-stone-900">{t}<div className="mt-0.5">{node}</div></label>;
  const steelSel = (kind: string, k: string) => (
    <select value="" onChange={(e) => e.target.value && set(k, e.target.value)} className="mt-0.5 block w-28 rounded border border-stone-300 px-1 py-1 text-[11px]"><option value="">pick a rate…</option>{steel.filter((s) => s.kind === kind).map((s) => <option key={s.label} value={s.rs_per_kg}>{s.label} ₹{s.rs_per_kg}</option>)}</select>
  );
  const coatings = rates.filter((r) => /coat/i.test(r.work_type)).map((r) => ({ label: `${r.roll_type} · ${r.coating}`, std: r.std_rate }));

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-stone-300 bg-white p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="text-[13px] font-semibold text-stone-900">1. The roll</div>
          <input ref={pick} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" className="hidden" onChange={(e) => void readDrawing(e.target.files)} />
          <button type="button" onClick={() => pick.current?.click()} disabled={busy} className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 text-[12.5px] font-semibold text-sky-900 hover:border-sky-600 disabled:opacity-50">{busy ? "Reading…" : "Read a drawing and fill the boxes"}</button>
          {msg && <span className="text-[12px] text-stone-950">{msg}</span>}
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {lab("Roll type", <input value={f.roller} onChange={(e) => set("roller", e.target.value)} placeholder="Press felt roll" className="w-full rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[13px]" />)}
          {lab("Quantity", input("qty", "w-full"))}
          {lab("Shell outer dia (mm)", input("od", "w-full"))}
          {lab("Shell thickness (mm)", input("thk", "w-full"))}
          {lab("Finished dia after coating (mm)", input("dia", "w-full"))}
          {lab("Face length (mm)", input("fl", "w-full"))}
          {lab("Overall length (mm)", input("oal", "w-full"))}
          {lab("Bearing no.", <input value={f.bearingNo} onChange={(e) => set("bearingNo", e.target.value)} className="w-full rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[13px]" />)}
        </div>
      </div>

      <div className="overflow-x-auto rounded-xl border border-stone-300 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-stone-200 px-4 py-2">
          <div className="text-[13px] font-semibold text-stone-900">2. The costing <span className="font-normal text-stone-900">· yellow = you type · grey = the formula with your numbers · bold = the answer</span></div>
          <span className="text-[11px] text-stone-900">π = {PI} · steel density = {STEEL_DENSITY}</span>
        </div>
        <table className="w-full min-w-[820px] text-[13px]">
          <tbody>
            {row("a", "Pipe / Shell",
              <>{lab("Cut length (mm)", <input value={touchedLen ? f.pipeLen : f.pipeLen || f.fl} onChange={(e) => { setTouchedLen(true); set("pipeLen", e.target.value); }} className={cell} inputMode="decimal" />)}{lab("Rs per kg", <div>{input("pipeRate")}{steelSel("pipe", "pipeRate")}</div>)}</>,
              <>weight = (OD − thk) × thk × {PI} × {STEEL_DENSITY} × length ÷ 1,000,000<br />= ({fx(c.od, 0)} − {fx(c.thk, 0)}) × {fx(c.thk, 0)} × {PI} × {STEEL_DENSITY} × {fx(c.len, 0)} ÷ 1,000,000 = <b>{fx(c.pipeKg)} kg</b><br />amount = {fx(c.pipeKg)} × ₹{fx(n(f.pipeRate), 0)}</>, <>₹ {inr(c.pipeAmt)}</>)}
            {row("b", "Hub / Casting (journals)",
              <>{lab("Weight (kg)", input("castingKg"))}{lab("Rs per kg", <div>{input("castingRate")}{steelSel("casting", "castingRate")}</div>)}</>,
              <>amount = weight × Rs per kg<br />= {fx(n(f.castingKg))} × ₹{fx(n(f.castingRate), 0)}</>, <>₹ {inr(c.castAmt)}</>)}
            {row("c", "Through shaft (if any)",
              <>{lab("Dia (mm)", input("shaftDia"))}{lab("Length (mm)", input("shaftLen"))}{lab("Rs per kg", <div>{input("shaftRate")}{steelSel("shaft", "shaftRate")}</div>)}</>,
              <>weight = dia × dia × {PI} × {STEEL_DENSITY} × length ÷ 4,000,000 = <b>{fx(c.shKg)} kg</b><br />amount = {fx(c.shKg)} × ₹{fx(n(f.shaftRate), 0)}</>, <>₹ {inr(c.shAmt)}</>)}
            {row("d", "Value addition on a + b + c",
              <>{lab("Value addition %", input("marginPct", "w-16"))}</>,
              <>margin = (a + b + c) × % ÷ 100<br />= ({inr(c.pipeAmt)} + {inr(c.castAmt)} + {inr(c.shAmt)}) × {f.marginPct || 0} ÷ 100<br /><span className="text-stone-800">covering, machining and other items carry no margin</span></>, <>₹ {inr(c.margin)}</>)}
            {row("e", "Coating",
              <>{lab("Rate per sq cm (₹)", <div>{input("coatRate")}<select value="" onChange={(e) => e.target.value && set("coatRate", e.target.value)} className="mt-0.5 block w-36 rounded border border-stone-300 px-1 py-1 text-[11px]"><option value="">from the rate card…</option>{coatings.map((x, i) => <option key={i} value={x.std}>{x.label} ₹{x.std}</option>)}</select></div>)}</>,
              <>amount = finished dia × face length × rate ÷ 100<br />= {fx(n(f.dia), 0)} × {fx(n(f.fl), 0)} × {fx(n(f.coatRate), 2)} ÷ 100</>, <>₹ {inr(c.coat)}</>)}
            {row("f", "Machining", <>{lab("Rs", input("machining"))}</>, <>typed in as it is</>, <>₹ {inr(n(f.machining))}</>)}
            {row("g", "Other items (bought-out)",
              <>{[1, 2, 3].map((i) => <div key={i} className="text-[10.5px] text-stone-900"><input value={f[`subName${i}`]} onChange={(e) => set(`subName${i}`, e.target.value)} className="mb-0.5 block w-24 rounded border border-transparent bg-transparent px-1 text-[10.5px] text-stone-950 hover:border-stone-300" />{input(`sub${i}`)}</div>)}</>,
              <>added as they are: {[1, 2, 3].map((i) => `${f[`subName${i}`]} ${inr(n(f[`sub${i}`]))}`).join(" + ")}</>, <>₹ {inr(c.subs)}</>)}
            {row("=", "Price for one roll", <></>, <>a + b + c + d + e + f + g<br />= {inr(c.pipeAmt)} + {inr(c.castAmt)} + {inr(c.shAmt)} + {inr(c.margin)} + {inr(c.coat)} + {inr(n(f.machining))} + {inr(c.subs)}</>, <span className="text-[16px]">₹ {inr(c.total)}</span>, true)}
            {row("×", `For ${Math.max(1, Math.round(n(f.qty)) || 1)} roll${(Math.round(n(f.qty)) || 1) > 1 ? "s" : ""}`, <></>, <>price for one × quantity (before GST 18%)</>, <>₹ {inr(c.grand)}</>, true)}
          </tbody>
        </table>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border border-stone-300 bg-white p-4">
          <div className="text-[13px] font-semibold text-stone-900">3. Make the quotation</div>
          <p className="mt-1 text-[12px] text-stone-950">Pick the enquiry. The quotation opens with this roll and price already in it, and the worksheet stays open under the roll so it can be changed.</p>
          <input value={q} onChange={(e) => void search(e.target.value)} placeholder="Type the company (e.g. Kwatra)…" className="mt-2 w-full rounded-lg border border-stone-300 px-3 py-2 text-[13px]" />
          {hits.length > 0 && <div className="mt-1 max-h-44 overflow-y-auto rounded-lg border border-stone-200">{hits.map((h) => <button key={h.id} type="button" onClick={() => toQuotation(h.id)} className="block w-full border-b border-stone-100 px-3 py-1.5 text-left text-[12.5px] hover:bg-red-50"><b>{h.company}</b> <span className="text-stone-900">{h.subject ?? ""} {h.d ? `· ${h.d}` : ""}</span></button>)}</div>}
          {q.trim().length >= 2 && hits.length === 0 && <div className="mt-1 text-[12px] text-stone-900">No enquiry found for that. <a href="/enquiries/new" className="text-red-700 underline">Make the enquiry first</a>.</div>}
        </div>
        <div className="rounded-xl border border-stone-300 bg-white p-4">
          <div className="text-[13px] font-semibold text-stone-900">Still missing</div>
          {missing.length === 0 ? <p className="mt-1 text-[12.5px] text-emerald-800">Every input is filled.</p> : <ul className="mt-1 list-disc pl-5 text-[12.5px] text-stone-800">{missing.map((m) => <li key={m}>{m}</li>)}</ul>}
          <button type="button" onClick={forMohit} className="mt-2 rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-[12.5px] font-semibold text-stone-800 hover:border-stone-600">{copied ? "Copied ✓" : "Copy a message for Mohit"}</button>
        </div>
      </div>
    </div>
  );
}
