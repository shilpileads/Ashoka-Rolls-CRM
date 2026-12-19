"use client";
import { useRef, useState } from "react";
import CompanyBox from "@/components/CompanyBox";
import { RULES, coatAllowFor, materialCriteria, sheetCost, workings } from "@/lib/costRules";
import { drawnRollerName, rateKeysFor } from "@/lib/rollerName";
import MaterialWhy from "@/components/MaterialWhy";
import RateRef from "@/components/RateRef";
import SheetRef from "@/components/SheetRef";

type Rate = { work_type: string; dia_from: number | null; dia_to: number | null; roll_type: string; coating: string; section: string | null; thickness: string | null; hardness: string | null; min_rate: number; std_rate: number };
type Up = { name: string; path: string; href: string | null };
type Bag = Record<string, unknown>;
interface Roll { id: number; href: string | null; drawn: Bag; msg: Bag; typed: Record<string, string> }
type Src = "you" | "drawing" | "message" | "rule" | "assumed" | "";

const S = (x: unknown) => (x === null || x === undefined ? "" : String(x).trim());
const N = (x: unknown) => { const v = parseFloat(S(x).replace(/,/g, "")); return Number.isFinite(v) ? v : 0; };
const f0 = (x: number) => Math.round(x).toLocaleString("en-IN");
const f1 = (x: number) => x.toLocaleString("en-IN", { maximumFractionDigits: 1, minimumFractionDigits: 1 });
const inp = "h-9 w-full rounded-md border border-stone-300 bg-white px-2 text-[13px] text-stone-950 placeholder:text-stone-600 focus:border-red-500 focus:outline-none";
const SRC_TONE: Record<Src, string> = { you: "bg-stone-900 text-white", drawing: "bg-sky-100 text-sky-900", message: "bg-violet-100 text-violet-900", rule: "bg-emerald-100 text-emerald-900", assumed: "bg-amber-100 text-amber-900", "": "bg-red-100 text-red-800" };
const SRC_LABEL: Record<Src, string> = { you: "typed", drawing: "drawing", message: "message", rule: "rule", assumed: "assumed", "": "needs you" };

const Badge = ({ s }: { s: Src }) => <span className={`inline-block shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${SRC_TONE[s]}`}>{SRC_LABEL[s]}</span>;
const TONES: Record<string, { head: string; dot: string; line: string }> = {
  roll: { head: "bg-sky-50", dot: "bg-sky-700", line: "border-sky-300" },
  sizes: { head: "bg-indigo-50", dot: "bg-indigo-700", line: "border-indigo-300" },
  material: { head: "bg-violet-50", dot: "bg-violet-700", line: "border-violet-300" },
  pipe: { head: "bg-teal-50", dot: "bg-teal-700", line: "border-teal-300" },
  hub: { head: "bg-orange-50", dot: "bg-orange-700", line: "border-orange-300" },
  shaft: { head: "bg-emerald-50", dot: "bg-emerald-700", line: "border-emerald-300" },
  bearings: { head: "bg-stone-100", dot: "bg-stone-600", line: "border-stone-300" },
  margin: { head: "bg-amber-50", dot: "bg-amber-700", line: "border-amber-300" },
  price: { head: "bg-rose-50", dot: "bg-rose-700", line: "border-rose-300" },
  quote: { head: "bg-stone-100", dot: "bg-stone-700", line: "border-stone-300" },
};
const Card = ({ n, tone = "quote", sub, title, right, open = true, children }: { n?: number; tone?: string; sub?: string; title: string; right?: React.ReactNode; open?: boolean; children: React.ReactNode }) => {
  const t = TONES[tone] ?? TONES.quote;
  return (
    <details open={open} className={`group overflow-hidden rounded-xl border bg-white ${t.line}`}>
      <summary className={`flex cursor-pointer list-none items-center gap-3 px-4 py-2.5 [&::-webkit-details-marker]:hidden ${t.head}`}>
        {n !== undefined && <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-bold text-white ${t.dot}`}>{n}</span>}
        <span className="min-w-0">
          <span className="block text-[16px] font-bold leading-tight text-stone-950">{title}</span>
          {sub && <span className="block text-[12px] leading-tight text-stone-700">{sub}</span>}
        </span>
        <span className="ml-auto text-[13px] font-semibold tabular-nums text-stone-950">{right}</span>
        <span className="text-stone-700 transition group-open:rotate-90">▸</span>
      </summary>
      <div className={`space-y-2 border-t px-4 py-3 ${t.line}`}>{children}</div>
    </details>
  );
};
const Working = ({ lines }: { lines: string[] }) => (lines.length ? <div className="space-y-0.5 rounded-md bg-stone-50 px-3 py-2 text-[12.5px] leading-relaxed tabular-nums text-stone-950">{lines.map((l, i) => <div key={i}>{l}</div>)}</div> : null);

/**
 * New roll, start to finish: read the message and the drawings, then every box is filled from the drawing, the message or a rule, and says which.
 * Steel or cast iron is decided by its questions; pipe, hub or flange, shaft, margin, coating and machining are worked out with their formulas;
 * the quotation text is written; Save makes the enquiry and opens its quotation. Every number can be typed over, and the rest follows.
 */
export default function NewRollBuilder({ managers, rates, clientNames, sources, shaftRates, action, today }: {
  managers: { id: number; name: string }[]; rates: Rate[]; clientNames: string[]; sources: string[]; shaftRates: number[];
  action: (f: FormData) => void | Promise<void>; today: string;
}) {
  const [text, setText] = useState("");
  const [files, setFiles] = useState<Up[]>([]);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [rolls, setRolls] = useState<Roll[]>([]);
  const [job, setJob] = useState<"new" | "coat" | "grind" | "repair">("new");
  const [head, setHead] = useState({ company: "", contact: "", phone: "", email: "", manager: "", source: "Email", date: today });
  const pick = useRef<HTMLInputElement>(null);

  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy("Attaching…");
    const fd = new FormData(); [...list].forEach((x) => fd.append("files", x));
    try {
      const j = await (await fetch("/api/draft/upload", { method: "POST", body: fd })).json();
      if (j.error) throw new Error(j.error);
      setFiles((p) => [...p, ...(j.files as Up[])]);
      setNote(`${j.files.length} file(s) attached. Press Read to fill everything in.`);
    } catch (e) { setNote(String((e as Error).message)); } finally { setBusy(""); }
  };

  const letters = (x: string) => x.toLowerCase().replace(/[^a-z]/g, "");
  const readAll = async () => {
    setBusy("Reading the message and the drawings… (a new drawing takes about 20 seconds)");
    try {
      const j = await (await fetch("/api/draft/parse", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text, files: files.map((x) => ({ name: x.name, path: x.path })) }) })).json();
      const list: Bag[] = j.rolls?.length ? j.rolls : [{}];
      const out = await Promise.all(list.map(async (m, i) => {
        const href = S(m.drawing_href) || null;
        let drawn: Bag = {};
        const p = href ? new URL(href, window.location.origin).searchParams.get("p") : null;
        if (p) {
          try {
            const d = await (await fetch("/api/drawing/read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: p }) })).json();
            drawn = (d?.rolls?.[0]?.values ?? d?.values ?? {}) as Bag;
          } catch { /* the message still fills what it can */ }
        }
        return { id: i + 1, href, drawn, msg: m, typed: {} } as Roll;
      }));
      setRolls(out);
      const kind = S(j.kind).toLowerCase();
      setJob(j.type !== "jobwork" ? "new" : /repair/.test(kind) && !/coat|grind/.test(kind) ? "repair" : /grind/.test(kind) && !/coat/.test(kind) ? "grind" : "coat");
      const mg = S(j.manager) ? managers.find((u) => letters(u.name) === letters(S(j.manager)) || letters(u.name).includes(letters(S(j.manager)))) : undefined;
      const src = S(j.source) ? sources.find((x) => x.toLowerCase().startsWith(S(j.source).toLowerCase())) : undefined;
      setHead((h) => ({ ...h, company: h.company || S(j.company), contact: h.contact || S(j.contact?.name), phone: h.phone || S(j.contact?.phone), email: h.email || S(j.contact?.email),
        manager: h.manager || (mg ? String(mg.id) : ""), source: src ?? h.source, date: /^\d{4}-\d{2}-\d{2}$/.test(S(j.date)) ? S(j.date) : h.date }));
      setNote(`${out.length} roll${out.length > 1 ? "s" : ""} read. Check each card; type over anything that is wrong.`);
    } catch (e) { setNote(String((e as Error).message)); } finally { setBusy(""); }
  };
  const addBlank = () => setRolls((p) => [...p, { id: (p.at(-1)?.id ?? 0) + 1, href: null, drawn: {}, msg: {}, typed: {} }]);
  const setTyped = (id: number, k: string, v: string | null) => setRolls((p) => p.map((r) => {
    if (r.id !== id) return r;
    const t = { ...r.typed }; if (v === null) delete t[k]; else t[k] = v;
    return { ...r, typed: t };
  }));

  // ---------------------------------------------------------------- one roll, worked out
  const work = (r: Roll) => {
    const base = (k: string) => S(r.drawn[k]) || S(r.msg[k]);
    const src = (k: string): Src => (r.typed[k] !== undefined ? "you" : S(r.drawn[k]) ? "drawing" : S(r.msg[k]) ? "message" : "");
    const eff = (k: string) => (r.typed[k] !== undefined ? r.typed[k] : base(k));
    const roller = r.typed.roll_type ?? (S(r.drawn.roll_type) ? drawnRollerName(S(r.drawn.roll_type), S(r.msg.roll_type)) : S(r.msg.roll_type));
    const rollerSrc: Src = r.typed.roll_type !== undefined ? "you" : S(r.drawn.roll_type) ? "drawing" : S(r.msg.roll_type) ? "message" : "";
    const crit = materialCriteria({ thk: N(r.typed.shell_thk ?? base("shell_thk")), roller, drawConstr: base("construction"), shellMat: eff("shell_material") });
    const material = (r.typed.material === "steel" || r.typed.material === "ci" ? r.typed.material : crit.suggest) as "steel" | "ci";
    // our coating and its rate, from the rate card for this roller (a code like BDR still finds its coating)
    const rec = rates.filter((x) => x.work_type === "Recoating");
    const keys = [...new Set(rec.map((x) => x.roll_type))];
    const rk = rateKeysFor(keys, roller);
    const rows = rec.filter((x) => rk.includes(x.roll_type));
    const coats = [...new Set(rows.map((x) => x.coating))];
    // one coating on the card for this roller is ours; otherwise the client's own coating is ours when the card lists it for this roller
    const clientCoat = eff("coating").toLowerCase().replace(/[^a-z0-9]/g, "");
    const ourCoat = r.typed.ourcoat ?? (coats.length === 1 ? coats[0] : coats.find((c) => clientCoat && c.toLowerCase().replace(/[^a-z0-9]/g, "") === clientCoat) ?? "");
    const row = rows.find((x) => x.coating === ourCoat);
    const mode = r.typed.coatMode === "min" ? "min" : "std";
    const coatRate = r.typed.coatRate !== undefined ? N(r.typed.coatRate) : row ? (mode === "min" ? row.min_rate : row.std_rate) : 0;
    const v: Record<string, string> = {
      dia: eff("dia"), fl: eff("fl"), thk: r.typed.shell_thk ?? base("shell_thk"), od: r.typed.shell_od ?? base("shell_od"), coatAllow: r.typed.coatAllow ?? "", coatThk: eff("coating_thickness"),
      pipeRate: r.typed.pipeRate ?? "", castingKg: r.typed.castingKg ?? "", castingRate: r.typed.castingRate ?? "",
      shaftDia: eff("shaft_od"), shaftTol: r.typed.shaftTol ?? "", jLens: eff("journal_lens"), shaftLen: r.typed.shaft_len ?? "",
      shaftRate: r.typed.shaftRate ?? "", machining: r.typed.machining ?? "", sub1: r.typed.bh ?? "", sub2: r.typed.sl ?? "", sub3: r.typed.ln ?? "", sub4: r.typed.br ?? "",
      marginPct: r.typed.margin ?? String(RULES.margin), material, constr: base("construction"), shellMat: eff("shell_material"), bearingNo: eff("bearing_no"), roller,
    };
    const { d, cost } = sheetCost(v, coatRate);
    const wk = workings(v);
    // jobwork: re-coating and grinding are priced by area (dia x face length x rate / 100); repair is typed
    const gRows = rates.filter((x) => x.work_type === "Grinding");
    const grow = gRows.find((x) => rateKeysFor([x.roll_type], roller).length > 0) ?? gRows.find((x) => x.roll_type === "Any other roll" && d.finished >= (x.dia_from ?? 0) && d.finished < (x.dia_to ?? 1e9));
    const jobRate = job === "coat" ? coatRate : job === "grind" ? (r.typed.coatRate !== undefined ? N(r.typed.coatRate) : grow ? (mode === "min" ? grow.min_rate : grow.std_rate) : 0) : 0;
    const jobAmt = job === "repair" ? 0 : (d.finished * d.face * jobRate) / 100;
    const jobUnit = r.typed.price !== undefined ? N(r.typed.price) : jobAmt;
    const qty = Math.max(1, Math.round(N(eff("qty")) || 1));
    const oalCalc = d.lensSum > 0 && d.face > 0 ? d.face + 2 * d.lensSum : 0;
    const ask: string[] = [];
    if (!d.finished) ask.push("Roller dia"); if (!d.face) ask.push("Face length");
    if (d.thkAssumed) ask.push(`Pipe wall thickness (taken as ${RULES.defaultThk} mm for now)`);
    if (!eff("shell_material")) ask.push("Pipe material (steel or cast iron)");
    if (!d.shaftDrawing) ask.push("Shaft diameter"); if (!d.lensSum && !N(r.typed.shaft_len)) ask.push("Journal lengths (one side)");
    if (!eff("bearing_no")) ask.push("Bearing number"); if (!d.shaftRate) ask.push("Shaft rate per kg");
    if (!ourCoat) ask.push("Which of our coatings"); if (!d.hubKg) ask.push(material === "ci" ? "Flange weight (not on the flange sheet for this size or bearing)" : "Hub weight (pipe size outside the hub sheet)");
    const unit = job === "new" ? Math.round(cost.total) : Math.round(jobUnit);
    return { base, src, eff, roller, rollerSrc, crit, material, coats, ourCoat, row, mode, coatRate, d, cost, wk, qty, oalCalc, ask, grow, jobRate, jobAmt, jobUnit, unit };
  };

  // ---------------------------------------------------------------- small building blocks
  /** One row: label, the value (type to change), where it came from, and how it was worked out. */
  /** A worked-out box that cannot be typed in: the formula in words first, then the same sum with the real numbers. */
  const calc = (label: string, value: string, tpl: string, filled?: string) => (
    <div className="grid items-start gap-2 border-b border-stone-100 py-1.5 md:grid-cols-[14rem_10rem_5.5rem_1fr]">
      <span className="pt-1.5 text-[13px] font-medium text-stone-950">{label}</span>
      <input readOnly value={value} className={`${inp} bg-stone-100 font-semibold`} />
      <Badge s={value ? "rule" : ""} />
      <span className="text-[12px] leading-snug"><span className="block italic text-stone-600">{tpl}</span>{filled && <span className="mt-0.5 inline-block rounded bg-indigo-50 px-1.5 py-0.5 font-medium tabular-nums text-indigo-950">{filled}</span>}</span>
    </div>
  );
  const row = (r: Roll, label: string, key: string, shown: string, s: Src, how?: string, placeholder = "", tpl?: string) => (
    <div className="grid items-center gap-2 border-b border-stone-100 py-1.5 md:grid-cols-[14rem_10rem_5.5rem_1fr]">
      <span className="text-[13px] font-medium text-stone-950">{label}</span>
      <span className="flex items-center gap-1">
        <input value={shown} placeholder={placeholder} onChange={(e) => setTyped(r.id, key, e.target.value)} className={inp} />
        {r.typed[key] !== undefined && <button type="button" title="Go back to the drawing / rule" onClick={() => setTyped(r.id, key, null)} className="text-[13px] text-stone-700 hover:text-red-700">↺</button>}
      </span>
      <Badge s={s} />
      {tpl ? <span className="text-[12px] leading-snug"><span className="block italic text-stone-600">{tpl}</span>{how && <span className="mt-0.5 inline-block rounded bg-indigo-50 px-1.5 py-0.5 font-medium tabular-nums text-indigo-950">{how}</span>}</span> : <span className="text-[12px] leading-snug text-stone-900">{how}</span>}
    </div>
  );

  const all = rolls.map((r) => ({ r, w: work(r) }));
  const grand = all.reduce((a, { w }) => a + w.unit * w.qty, 0);

  return (
    <div className="space-y-4">
      {/* 1. what the client sent */}
      <div className="rounded-xl border border-stone-300 bg-white p-4">
        <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-stone-900">1. What the client sent: paste the message, attach the drawings, press Read</div>
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} placeholder="Paste the email or WhatsApp message here, or a few words: company, roller, quantity…" className="w-full rounded-md border border-stone-300 px-2.5 py-2 text-[13px] text-stone-950" />
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[11px] font-bold uppercase tracking-wide text-stone-900">What is it?</span>
          {([["new", "New roll"], ["coat", "Re-coating"], ["grind", "Grinding"], ["repair", "Repair"]] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => { setJob(k); if (rolls.length === 0) addBlank(); }} className={`rounded-full border px-3 py-1 text-[12.5px] font-semibold ${job === k ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white text-stone-950 hover:border-stone-600"}`}>{l}</button>
          ))}
          <span className="text-[11.5px] text-stone-800">pick one and its form opens below; Read picks it for you from the message</span>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <input ref={pick} type="file" multiple className="hidden" onChange={(e) => { void upload(e.target.files); e.target.value = ""; }} />
          <button type="button" onClick={() => pick.current?.click()} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-[13px] font-semibold text-stone-950 hover:border-stone-600">+ Attach drawings</button>
          <button type="button" onClick={readAll} disabled={!!busy || (!text.trim() && !files.length)} className="rounded-md bg-sky-700 px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-sky-800 disabled:opacity-40">Read</button>
          <button type="button" onClick={addBlank} className="text-[12.5px] text-stone-900 underline">or start a roll by hand</button>
          {files.map((x) => <a key={x.path} href={x.href ?? undefined} target="_blank" className="rounded bg-stone-100 px-2 py-1 text-[12px] font-medium text-stone-950">📎 {x.name}</a>)}
        </div>
        {(busy || note) && <div className="mt-2 rounded-md bg-sky-50 px-3 py-1.5 text-[12.5px] text-sky-950">{busy || note}</div>}
      </div>

      {rolls.length > 0 && (
        <form action={action} className="space-y-4">
          {/* the enquiry */}
          <div className="grid gap-3 rounded-xl border border-stone-300 bg-white p-4 md:grid-cols-4">
            {[["Company", "company", "list"], ["Contact person", "contact", ""], ["Phone", "phone", ""], ["Email", "email", ""]].map(([l, k, list]) => (
              <label key={k} className="text-[11px] font-bold uppercase tracking-wide text-stone-900">{l}
                {list ? <CompanyBox value={head.company} onChange={(v) => setHead((h) => ({ ...h, company: v }))} className={`${inp} mt-1 normal-case`} />
                  : <input value={head[k as keyof typeof head]} onChange={(e) => setHead((h) => ({ ...h, [k]: e.target.value }))} className={`${inp} mt-1 normal-case`} />}
              </label>
            ))}
            <label className="text-[11px] font-bold uppercase tracking-wide text-stone-900">Sales manager
              <select value={head.manager} onChange={(e) => setHead((h) => ({ ...h, manager: e.target.value }))} className={`${inp} mt-1 normal-case`}><option value="">Assign later</option>{managers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select>
            </label>
            <label className="text-[11px] font-bold uppercase tracking-wide text-stone-900">Source
              <select value={head.source} onChange={(e) => setHead((h) => ({ ...h, source: e.target.value }))} className={`${inp} mt-1 normal-case`}>{sources.map((x) => <option key={x}>{x}</option>)}</select>
            </label>
            <label className="text-[11px] font-bold uppercase tracking-wide text-stone-900">Received on
              <input type="date" value={head.date} onChange={(e) => setHead((h) => ({ ...h, date: e.target.value }))} className={`${inp} mt-1`} />
            </label>
          </div>

          {all.map(({ r, w }, ri) => {
            const { d, cost, wk } = w;
            const ci = w.material === "ci";
            const pre = `r${ri}_`;
            let sec = 0;
            const next = () => ++sec;
            return (
              <div key={r.id} className="space-y-3 rounded-2xl border-2 border-stone-300 bg-stone-50 p-3">
                <div className="flex flex-wrap items-center gap-2 px-1">
                  <span className="text-[17px] font-bold text-stone-950">Roll {ri + 1}: {w.roller || "roller not known"}</span>
                  {r.href && <a href={r.href} target="_blank" className="rounded bg-white px-2 py-0.5 text-[12px] font-semibold text-stone-950 ring-1 ring-stone-300">📎 Open drawing</a>}
                  <span className="ml-auto text-[13px] font-semibold tabular-nums text-stone-900">Qty {w.qty}</span>
                  <button type="button" onClick={() => setRolls((p) => p.filter((x) => x.id !== r.id))} className="text-[12px] text-red-700 underline">remove</button>
                </div>

                <Card n={next()} tone="roll" sub="What is being made" title="The roll" right={[w.roller, w.ourCoat].filter(Boolean).join(" · ")}>
                  {row(r, "Roller name", "roll_type", w.roller, w.rollerSrc, "the drawing's title, plus a code from the message such as BDR")}
                  {row(r, "Quantity", "qty", w.eff("qty") || "1", w.src("qty"))}
                  {row(r, "Drawing number", "drawing_no", w.eff("drawing_no"), w.src("drawing_no"))}
                  {row(r, "Client's coating", "coating", w.eff("coating"), w.src("coating"), "as the client wrote it")}
                  {row(r, "Hardness", "hardness", w.eff("hardness"), w.src("hardness"))}
                  <div className="grid items-center gap-2 py-1.5 md:grid-cols-[14rem_10rem_5.5rem_1fr]">
                    <span className="text-[13px] font-medium text-stone-950">Our coating</span>
                    <select value={w.ourCoat} onChange={(e) => setTyped(r.id, "ourcoat", e.target.value)} className={inp}>
                      <option value="">{w.coats.length ? "choose…" : "no match on the rate card"}</option>
                      {(w.coats.length ? w.coats : [...new Set(rates.map((x) => x.coating))]).map((c) => <option key={c}>{c}</option>)}
                    </select>
                    <Badge s={r.typed.ourcoat !== undefined ? "you" : w.ourCoat ? "rule" : ""} />
                    <span className="text-[12px] text-stone-900">{w.row ? `${w.row.roll_type} · ${w.row.section ?? ""} · ${w.row.thickness ?? ""} mm · ${w.row.hardness ?? ""}` : "from the rate card for this roller"}
                      <RateRef current={w.ourCoat} onPick={(x) => setTyped(r.id, "ourcoat", x.coating)} rows={rates.filter((x) => x.work_type === "Recoating").map((x) => ({ roller: x.roll_type, coating: x.coating, section: x.section, thickness: x.thickness, hardness: x.hardness }))} /></span>
                  </div>
                </Card>

                <Card n={next()} tone="sizes" sub="How big" title="Main sizes" right={d.finished ? `Ø ${f0(d.finished)} × ${f0(d.face)} mm` : ""}>
                  {row(r, "Roller dia, with coating (mm)", "dia", w.eff("dia"), w.src("dia"))}
                  {row(r, "Face length (mm)", "fl", w.eff("fl"), w.src("fl"))}
                  {row(r, "Overall length (mm)", "oal", r.typed.oal ?? (w.oalCalc ? String(w.oalCalc) : w.base("oal")), r.typed.oal !== undefined ? "you" : w.oalCalc ? "rule" : w.src("oal"),
                    w.oalCalc ? `= ${f0(d.face)} face + 2 × (${d.lens.join(" + ")} = ${f0(d.lensSum)}) = ${f0(w.oalCalc)} mm` : "face length + 2 × the journal steps on one side")}
                  {row(r, "Coating thickness (mm)", "coating_thickness", w.eff("coating_thickness") || (w.row?.thickness ?? ""), w.eff("coating_thickness") ? w.src("coating_thickness") : w.row?.thickness ? "rule" : "",
                    w.eff("coating_thickness") ? "given by the client" : w.row ? `from the rate card: our ${w.row.coating} coating, ${w.row.thickness ?? ""} mm` : "client has not said; choose our coating to fill it from the rate card")}
                </Card>

                {job === "new" && (<>
                <Card n={next()} tone="material" sub="Decides the weight sheet" title="Steel or cast iron" right={!w.crit.decided && !r.typed.material ? "not picked yet" : ci ? "Cast iron · flange, bolted" : "Steel · hub, shrink-fitted"}>
                  <MaterialWhy noRates list={w.crit.list} suggest={w.crit.suggest} why={w.crit.why} decided={w.crit.decided} chosen={r.typed.material === "steel" || r.typed.material === "ci" ? r.typed.material : ""}
                    onPick={(m) => setTyped(r.id, "material", m)} />
                  {r.typed.material && <button type="button" onClick={() => setTyped(r.id, "material", null)} className="text-[12px] text-stone-900 underline">let the app decide again</button>}
                </Card>

                <Card n={next()} tone="hub" sub="Weight from the sheet" title={!w.crit.decided && !r.typed.material ? "Hub · Plate · Gudgeon (steel) or Flange (cast iron)" : ci ? "Flange (cast iron, bolted)" : "Hub · Plate · Gudgeon (steel, shrink-fitted)"} right={d.hubKg ? `${f0(d.hubKg)} kg` : ""}>
                  {ci && row(r, "Bearing number", "bearing_no", w.eff("bearing_no"), w.src("bearing_no"), "", "", "the flange sheet is looked up by roller dia and bearing")}
                  {row(r, ci ? "Flange weight (kg)" : "Hub weight (kg)", "castingKg", r.typed.castingKg ?? (d.hubKg ? String(d.hubKg) : ""), r.typed.castingKg !== undefined ? "you" : d.hubKg ? "rule" : "", d.hubKg ? (ci ? d.hubHow : `pipe dia ${f0(d.pipeOd)} → ${d.hubHow}`) : "not on the sheet yet", "", ci ? "from the flange sheet, by roller dia and bearing" : "from the hub sheet, by pipe dia")}
                  <div className="pt-1">{(!w.crit.decided && !r.typed.material || !ci) && <SheetRef kind="hub" pipeOd={d.pipeOd} dia={d.finished} bearing={w.eff("bearing_no")} />}{(!w.crit.decided && !r.typed.material || ci) && <SheetRef kind="flange" pipeOd={d.pipeOd} dia={d.finished} bearing={w.eff("bearing_no")} />}</div>
                </Card>

                <Card n={next()} tone="pipe" sub="Material, size and wall" title="Pipe / Shell" right={d.pipeOd ? `OD ${f0(d.pipeOd)} · ID ${f0(d.pipeId)} mm${cost.pipeKg ? ` · ${f0(cost.pipeKg)} kg` : ""}` : ""}>
                  {row(r, "Pipe material", "shell_material", w.eff("shell_material"), w.src("shell_material"))}
                  {row(r, "Coating each side (mm)", "coatAllow", r.typed.coatAllow ?? String(coatAllowFor(w.eff("coating_thickness"))), r.typed.coatAllow !== undefined ? "you" : "rule", `${f0(d.allowEach)} mm`, "", `the client's coating thickness when given, else ${RULES.coatAllowEach} mm`)}
                  {row(r, "Pipe dia = OD (mm)", "shell_od", r.typed.shell_od ?? (d.pipeOd ? String(d.pipeOd) : ""), r.typed.shell_od !== undefined ? "you" : d.pipeOd ? "rule" : "", d.finished ? `${f0(d.finished)} − 2 × ${f0(d.allowEach)} = ${f0(d.pipeOd)}` : "", "", "roller dia − 2 × coating each side")}
                  {row(r, "Wall thickness (mm)", "shell_thk", r.typed.shell_thk ?? (w.base("shell_thk") || String(RULES.defaultThk)), r.typed.shell_thk !== undefined ? "you" : w.base("shell_thk") ? w.src("shell_thk") : "assumed", `${f0(d.thk)} mm${d.thkAssumed ? " (client has not said; above 40 mm is recommended)" : ""}`, "", `the client's wall thickness, else ${RULES.defaultThk} mm`)}
                  {row(r, "Pipe ID (mm)", "id_mm", d.pipeId ? String(d.pipeId) : "", "rule", d.pipeOd ? `${f0(d.pipeOd)} − 2 × ${f0(d.thk)} = ${f0(d.pipeId)}` : "", "", "OD − 2 × wall")}
                  {calc("Pipe length (mm)", d.pipeLen ? f0(d.pipeLen) : "", "the face length", d.pipeLen ? `${f0(d.pipeLen)}` : "")}
                  {calc("Pipe weight (kg)", cost.pipeKg > 0 ? f1(cost.pipeKg) : "", `3.14 ÷ 4 × (OD² − ID²) × length × 7.8 ÷ 1,000,000`, cost.pipeKg > 0 ? `3.14 ÷ 4 × (${f0(d.pipeOd)}² − ${f0(d.pipeId)}²) × ${f0(d.pipeLen)} × 7.8 ÷ 1,000,000 = ${f1(cost.pipeKg)}` : "")}
                </Card>

                <Card n={next()} tone="shaft" sub="Size and length" title="Shaft" right={d.shaftDia ? `Ø ${f0(d.shaftDia)} × ${f0(d.shaftLen)} mm${cost.shaftKg ? ` · ${f0(cost.shaftKg)} kg` : ""}` : ""}>
                  {row(r, "Shaft dia on drawing (mm)", "shaft_od", w.eff("shaft_od"), w.src("shaft_od"), "", "", "the largest journal dia at the ends, the one that goes into the hub")}
                  {row(r, "Extra added (mm)", "shaftTol", r.typed.shaftTol ?? String(RULES.shaftExtra), r.typed.shaftTol !== undefined ? "you" : "rule")}
                  {calc("Shaft dia used (mm)", d.shaftDia ? f0(d.shaftDia) : "", "drawing dia + extra", d.shaftDrawing ? `${f0(d.shaftDrawing)} + ${f0(d.shaftExtra)} = ${f0(d.shaftDia)}` : "")}
                  {row(r, "Journal steps, one side (mm)", "journal_lens", w.eff("journal_lens"), w.src("journal_lens"), d.lensSum ? `${d.lens.join(" + ")} = ${f0(d.lensSum)}` : "", "for example 218+261+150", "the journal steps from the roll end to the body")}
                  {row(r, "Shaft length (mm)", "shaft_len", r.typed.shaft_len ?? (d.shaftLen ? String(d.shaftLen) : ""), r.typed.shaft_len !== undefined ? "you" : d.lensSum ? "rule" : "", d.lensSum ? `${f0(d.lensSum)} × 2 + ${f0(d.insideEach)} × 2 = ${f0(d.shaftLen)}` : "", "", "journals × 2 sides + inside the hub × 2 sides")}
                  {calc("Shaft weight (kg)", cost.shaftKg > 0 ? f1(cost.shaftKg) : "", "dia² × 3.14 × 7.8 × length ÷ 4,000,000", cost.shaftKg > 0 ? `${f0(d.shaftDia)}² × 3.14 × 7.8 × ${f0(d.shaftLen)} ÷ 4,000,000 = ${f1(cost.shaftKg)}` : "")}
                </Card>

                <Card n={next()} tone="bearings" sub="Number, sleeve and centres" title="Bearings" right={w.eff("bearing_no")} open={ci}>
                  {row(r, "Bearing number", "bearing_no", w.eff("bearing_no"), w.src("bearing_no"))}
                  {row(r, "Sleeve (on the drawing)", "sleeve", w.eff("sleeve"), w.src("sleeve"))}
                  {row(r, "Bearing centres (mm)", "bearing_centre", w.eff("bearing_centre"), w.src("bearing_centre"))}
                </Card>

                </>)}

                {job === "new" && w.ask.filter((x) => !/rate/i.test(x)).length > 0 && (
                <Card n={next()} tone="price" sub="Missing from the drawing or message" title="To confirm with the client or Mohit">
                  <div className="px-1 py-2 text-[12.5px] text-amber-950">{w.ask.filter((x) => !/rate/i.test(x)).join(" · ")}</div>
                </Card>
                )}

                {job !== "new" && (!d.finished || !d.face) && (
                  <Card n={next()} tone="price" sub="Missing from the drawing or message" title="To confirm">
                    <div className="px-1 py-2 text-[12.5px] text-amber-950">{[!d.finished ? "Roller dia" : "", !d.face ? "Face length" : ""].filter(Boolean).join(" · ")}</div>
                  </Card>
                )}

                <Card n={next()} tone="quote" sub="As it will print" title="On the quotation" right="" open={false}>
                  <div className="rounded-md border border-stone-300 bg-white px-3 py-2 text-[13px] leading-relaxed text-stone-950">
                    <div className="font-bold">{job === "new" ? "New " : job === "coat" ? "Re-Coating of " : job === "grind" ? "Grinding of " : "Repair of "}{w.roller || "Roll"}{job !== "grind" && job !== "repair" && w.ourCoat ? ` With ${/coating$/i.test(w.ourCoat) ? w.ourCoat : `${w.ourCoat} Coating`}` : ""}</div>
                    {d.finished > 0 && <div>Complete to Size : Dia {f0(d.finished)} x {f0(d.face)} mm FL.</div>}
                    {w.eff("bearing_no") && <div>Bearing No. : {w.eff("bearing_no")}{w.eff("bearing_centre") ? `; Bearing Centre : ${w.eff("bearing_centre")} mm` : ""}</div>}
                    {job === "new" && !d.thkAssumed && <div>Shell Thickness : {f0(d.thk)} mm</div>}
                    {w.eff("coating_thickness") && <div>Coating Thickness : {w.eff("coating_thickness")} mm{w.eff("hardness") ? `; Hardness : ${w.eff("hardness")}` : ""}</div>}
                    {w.eff("drawing_no") && <div>(Drawing No. {w.eff("drawing_no")})</div>}
                    <div className="mt-1 font-semibold">Qty {w.qty}</div>
                  </div>
                </Card>

                {/* what is saved for this roll */}
                <input type="hidden" name={`${pre}roller_new`} value={w.roller} />
                <input type="hidden" name={`${pre}qty`} value={w.qty} />
                <input type="hidden" name={`${pre}coating_new`} value={w.eff("coating")} />
                <input type="hidden" name={`${pre}ourcoat_new`} value={w.ourCoat} />
                {Object.entries(job !== "new" ? {
                  dia: d.finished || "", fl: d.face || "", coating_thickness: w.eff("coating_thickness"), hardness: w.eff("hardness"), drawing_no: w.eff("drawing_no"), other_spec: w.eff("other_spec"), bearing_no: w.eff("bearing_no"), sleeve: w.eff("sleeve"), bearing_centre: w.eff("bearing_centre"),
                } : {
                  dia: d.finished || "", fl: d.face || "", oal: r.typed.oal ?? (w.oalCalc || w.base("oal")), shell_od: d.pipeOd || "", shell_thk: d.thk || "", id_mm: d.pipeId || "",
                  shaft_od: d.shaftDrawing || "", shaft_len: d.shaftLen || "", journal_lens: w.eff("journal_lens"), construction: !w.crit.decided && !r.typed.material ? "" : ci ? "Flange, bolted" : "Hub (gudgeon / plate), shrink-fitted",
                  roll_material: !w.crit.decided && !r.typed.material ? "" : ci ? "Cast iron" : "Steel", shell_material: w.eff("shell_material"), bearing_no: w.eff("bearing_no"), bearing_centre: w.eff("bearing_centre"),
                  coating_thickness: w.eff("coating_thickness"), hardness: w.eff("hardness"), drawing_no: w.eff("drawing_no"), other_spec: w.eff("other_spec"),
                }).map(([k, val]) => <input key={k} type="hidden" name={`${pre}${k}`} value={String(val ?? "")} />)}
              </div>
            );
          })}

          <button type="button" onClick={addBlank} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-[13px] font-semibold text-stone-950 hover:border-stone-600">+ Another roll</button>

          {/* what the enquiry is saved with */}
          <input type="hidden" name="new_client_name" value={head.company} />
          <input type="hidden" name="contact_name" value={head.contact} />
          <input type="hidden" name="contact_phone" value={head.phone} />
          <input type="hidden" name="contact_email" value={head.email} />
          <input type="hidden" name="sales_manager_id" value={head.manager} />
          <input type="hidden" name="source" value={head.source} />
          <input type="hidden" name="enquiry_date" value={head.date} />
          <input type="hidden" name="work" value={job === "new" ? "new_roll" : "jobwork"} />
          {job !== "new" && <input type="hidden" name="work_kind" value={job === "coat" ? "Recoating" : job === "grind" ? "Grinding" : "Repair"} />}
          <input type="hidden" name="pasted_text" value={text} />
          <input type="hidden" name="roll_count" value={rolls.length} />
          <input type="hidden" name="file_count" value={files.length} />
          {files.map((x, i) => <span key={x.path}><input type="hidden" name={`file_${i}_path`} value={x.path} /><input type="hidden" name={`file_${i}_name`} value={x.name} /></span>)}
          <input type="hidden" name="next" value="quote" />

          <div className="sticky bottom-2 flex flex-wrap items-center gap-3 rounded-xl border border-stone-300 bg-white px-4 py-3 shadow">
            <button disabled={!head.company.trim()} className="ml-auto rounded-lg bg-red-600 px-4 py-2 text-[14px] font-semibold text-white hover:bg-red-700 disabled:opacity-40">Save enquiry and open the quotation →</button>
            {!head.company.trim() && <span className="text-[12px] text-red-700">Type the company first</span>}
          </div>
        </form>
      )}
    </div>
  );
}
