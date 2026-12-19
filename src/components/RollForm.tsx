"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { drawnRollerName, rateKeysFor } from "@/lib/rollerName";
import RateRef from "@/components/RateRef";
import SheetRef from "@/components/SheetRef";
import MaterialWhy from "@/components/MaterialWhy";
import { fieldCalc, fieldValue, materialCriteria, workings } from "@/lib/costRules";
import { FIELDS, tiers, type FieldKey } from "@/lib/rollSpec";
import type { RollOptions } from "@/lib/rollOptions";

type Initial = {
  id?: number; qty?: number | null; field_status?: Record<string, string> | null;
  drawing_href?: string | null; drawing_file?: string | null; ai_keys?: string[] | null;
} & Partial<Record<string, unknown>>;
interface Props {
  enquiryId?: number; work: string; kind: string; options: RollOptions; initial?: Initial;
  action?: (f: FormData) => void | Promise<void>; submitLabel?: string;
  /** bare: the fields only, to sit inside a bigger form (several rolls in one form). Work type is then decided by the parent. */
  bare?: boolean; prefix?: string; controlled?: { work: string; kind: string };
  /** a drawing that shows several rolls: the first fills this block, the others are handed to the parent as new blocks */
  onMoreRolls?: (rolls: Initial[]) => void;
  /** what is missing / worth checking is hidden until asked for (parent-controlled when several rolls share one form) */
  showFlags?: boolean;
}

const ADD = "__add__";
const box = "w-full rounded-md border bg-white px-2.5 py-1.5 text-[13px] text-stone-900 outline-none focus:border-stone-500";
const LONG = ["shell_material", "shaft_material", "journal_type", "repair_work", "other_spec", "dyn_balancing"];

type Tone = "none" | "missing" | "drawing" | "check" | "name" | "na";
const PILL: Record<Exclude<Tone, "none">, { t: string; c: string }> = {
  missing: { t: "Missing", c: "bg-amber-100 text-amber-900" },
  drawing: { t: "From drawing", c: "bg-sky-100 text-sky-900" },
  check: { t: "Check", c: "bg-amber-100 text-amber-900" },
  name: { t: "From file name", c: "bg-violet-100 text-violet-900" },
  na: { t: "N/A", c: "bg-stone-200 text-stone-700" },
};
const PLAIN = "border-stone-300";
const BORDER: Record<Tone, string> = { none: PLAIN, missing: PLAIN, drawing: PLAIN, check: PLAIN, name: PLAIN, na: "border-dashed border-stone-300 bg-stone-50" };

/** One labelled box. The label sits on the left, its status (if any) on the right, so every box lines up the same way. */
function Field({ label, tone, children, extra, wide }: { label: string; tone: Tone; children: React.ReactNode; extra?: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`group ${wide ? "md:col-span-2" : ""}`}>
      <div className="mb-1 flex min-h-[18px] items-center justify-between gap-2">
        <span className="text-[11.5px] font-medium text-stone-700">{label}</span>
        <span className="flex items-center gap-1.5">
          {extra}
          {tone === "na" && <span className={`rounded-full px-1.5 py-px text-[10px] font-semibold leading-4 ${PILL.na.c}`}>{PILL.na.t}</span>}
        </span>
      </div>
      {children}
    </div>
  );
}

/** At most three drawings are read at the same time, so a mail with many drawings does not hit the AI's rate limit. */
const gate = (() => {
  let running = 0; const waiting: (() => void)[] = [];
  return {
    acquire: () => new Promise<void>((res) => { if (running < 3) { running++; res(); } else waiting.push(() => { running++; res(); }); }),
    release: () => { running--; waiting.shift()?.(); },
  };
})();

export default function RollForm({ enquiryId, work: work0, kind: kind0, options, initial, action, submitLabel = "Save roll", bare = false, prefix = "", controlled, onMoreRolls, showFlags }: Props) {
  const [workState, setWork] = useState(work0 === "new_roll" ? "new_roll" : "jobwork");
  const [kind, setKind] = useState(options.workKinds.includes(kind0) ? kind0 : kind0 ? ADD : "");
  const [kindNew, setKindNew] = useState(options.workKinds.includes(kind0) ? "" : kind0);
  const r0 = String(initial?.roll_type ?? "");
  const known = (n: string) => options.own.some((x) => x.toLowerCase() === n.toLowerCase()) || options.client.some((x) => x.toLowerCase() === n.toLowerCase());
  const [roller, setRoller] = useState(r0 && known(r0) ? (options.own.concat(options.client).find((x) => x.toLowerCase() === r0.toLowerCase()) ?? r0) : r0 ? ADD : "");
  const [rollerNew, setRollerNew] = useState(r0 && !known(r0) ? r0 : "");
  const c0 = String(initial?.coating ?? "");
  const [coating, setCoating] = useState(options.coatings.includes(c0) || !c0 ? c0 : ADD);
  const [coatingNew, setCoatingNew] = useState(options.coatings.includes(c0) ? "" : c0);
  const oc0 = String(initial?.our_coating ?? "");
  const rowsFor = (name: string) => {
    const seen = new Set<string>();
    return rateKeysFor(Object.keys(options.rateRows), name).flatMap((k) => options.rateRows[k] ?? []).filter((r) => (seen.has(r.coating) ? false : (seen.add(r.coating), true)));
  };
  // only a roller with exactly one coating on the rate card is filled in for you; with two or more you choose
  const suggest = (name: string) => { const r = rowsFor(name); return r.length === 1 ? r[0].coating : ""; };
  // our coating: the saved one, else the rate card's single one, else the coating the client named when it is one of ours for this roller
  const clientIsOurs = c0 ? rowsFor(r0).find((x) => x.coating.toLowerCase() === c0.toLowerCase())?.coating ?? "" : "";
  const startOur = oc0 || (!initial?.id ? suggest(r0) || clientIsOurs : clientIsOurs);
  const [ourCoat, setOurCoat] = useState(options.coatings.includes(startOur) || !startOur ? startOur : ADD);
  const [ourManual, setOurManual] = useState(!!oc0); // a coating a person chose (or that was saved) is never replaced by a suggestion
  const [ourCoatNew, setOurCoatNew] = useState(options.coatings.includes(startOur) ? "" : startOur);
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(FIELDS.map((f) => [f.key, initial?.[f.key] != null ? String(initial[f.key]) : ""])));
  const [manualNa, setManualNa] = useState<string[]>(() => FIELDS.filter((f) => initial?.field_status?.[f.key] === "na" && !initial?.[f.key]).map((f) => f.key));
  const [forced, setForced] = useState<string[]>([]);
  const [qtyVal, setQtyVal] = useState(String(initial?.qty ?? 1));
  const [aiKeys, setAiKeys] = useState<string[]>(initial?.ai_keys ?? []);   // read from the drawing, not yet confirmed by a person
  const [unsureKeys, setUnsureKeys] = useState<string[]>(() => Object.entries(initial?.field_status ?? {}).filter(([, v]) => v === "unsure").map(([k]) => k));
  const [reading, setReading] = useState(false);
  const [readMsg, setReadMsg] = useState("");
  const [flagsState, setFlagsState] = useState(false);
  const flags = showFlags ?? flagsState;

  const work = controlled?.work ?? workState;
  const kindText = controlled ? controlled.kind : kind === ADD ? kindNew : kind;
  const t = useMemo(() => tiers(work, kindText), [work, kindText]);
  const rollerName = roller === ADD ? rollerNew : roller;
  // steel or cast iron, and hub or flange: suggested from the roller, the pipe material and the drawing (only what is typed or read counts as evidence)
  const crit = useMemo(() => materialCriteria({ thk: Number(vals.shell_thk) || 0, roller: rollerName, drawConstr: vals.construction ?? "", shellMat: vals.shell_material ?? "" }),
    [vals.shell_thk, vals.construction, vals.shell_material, rollerName]);
  /** What an empty box shows, worked out by the rule behind it (nothing is stored until it is typed over or the form is saved). */
  /** The rate-card row for this roller and our coating (one coating on the card counts as chosen). */
  const ourRow = () => {
    const rr = rowsFor(rollerName), oc = ourCoat === ADD ? ourCoatNew : ourCoat;
    return rr.find((x) => x.coating === oc) ?? (rr.length === 1 ? rr[0] : undefined);
  };
  const autoFor = (k: FieldKey): string | null => {
    // the client's coating thickness when given; otherwise the thickness the rate card gives for our coating on this roller
    if (k === "coating_thickness") return ourRow()?.thickness ?? null;
    // steel or cast iron, and hub or flange, are decided on every job from the roller, the pipe material and the drawing
    if (k === "roll_material" || k === "construction") {
      if (!crit.decided) return null;
      return k === "roll_material" ? (crit.suggest === "ci" ? "Cast iron" : "Steel") : (crit.suggest === "ci" ? "Flange, bolted" : "Hub (gudgeon / plate), shrink-fitted");
    }
    if (work !== "new_roll") return null;
    const val = fieldValue(k, vals as Record<string, string>);
    return val === null ? null : String(val);
  };
  const isOwn = options.own.some((x) => x.toLowerCase() === rollerName.toLowerCase());
  const nm = (k: string) => `${prefix}${k}`;

  const pickRoller = (v: string) => {
    setRoller(v);
    const rr = rowsFor(v);
    if (rr.length) { // your rate card knows this roller
      if (!ourManual || !ourCoat) setOurCoat(rr.length === 1 ? rr[0].coating : ""); // two or more coatings: left empty so you choose
    }
  };
  const setRollerText = (v: string) => {
    const hit = options.own.concat(options.client).find((x) => x.toLowerCase() === v.trim().toLowerCase());
    if (hit) { pickRoller(hit); setRollerNew(""); } else {
      setRoller(v ? ADD : ""); setRollerNew(v);
      const rr = rowsFor(v);
      if (rr.length === 1 && (!ourManual || !ourCoat)) setOurCoat(rr[0].coating);
    }
    confirm("roll_type");
  };
  const setCoatingText = (v: string) => {
    const hit = options.coatings.find((x) => x.toLowerCase() === v.trim().toLowerCase());
    if (hit) { setCoating(hit); setCoatingNew(""); } else { setCoating(v ? ADD : ""); setCoatingNew(v); }
    confirm("coating");
  };
  const setOurText = (v: string) => {
    const hit = options.coatings.find((x) => x.toLowerCase() === v.trim().toLowerCase());
    if (hit) { setOurCoat(hit); setOurCoatNew(""); } else { setOurCoat(v ? ADD : ""); setOurCoatNew(v); }
    setOurManual(true);
  };
  const toggleNa = (k: string) => setManualNa((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  const confirm = (k: string) => { setAiKeys((p) => p.filter((x) => x !== k)); setUnsureKeys((p) => p.filter((x) => x !== k)); };

  /** Asks the drawing reader for this drawing and fills only the boxes that are still empty. A drawing with several rolls gives several blocks. */
  const readNow = async () => {
    await gate.acquire();
    try { await readNowInner(); } finally { gate.release(); }
  };
  const readNowInner = async () => {
    const href = initial?.drawing_href;
    if (!href || reading) return;
    const p = new URL(href, window.location.origin).searchParams.get("p");
    if (!p) return;
    setReading(true); setReadMsg("Reading the drawing…");
    try {
      const r = await fetch("/api/drawing/read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path: p }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Could not read the drawing");
      const list: { values: Record<string, string | number>; unsure: string[] }[] = (j.rolls as { values: Record<string, string | number>; unsure: string[] }[] | undefined) ?? [{ values: j.values as Record<string, string | number>, unsure: (j.unsure as string[]) ?? [] }];
      const v = list[0].values;
      const next = { ...vals }, filled: string[] = [];
      const extra: string[] = [];
      for (const f of FIELDS) {
        if (f.key === "coating") continue;
        if (v[f.key] !== undefined && !String(vals[f.key] ?? "").trim()) {
          // a detail this kind of job has no box for is kept as a line in "Other details", not dropped and not given a box of its own
          if (t[f.key] === "na" && f.key !== "other_spec" && f.key !== "drawing_no") { extra.push(`${f.label.replace(/ \(mm\)/, "")}: ${v[f.key]}`); continue; }
          next[f.key] = String(v[f.key]); filled.push(f.key);
        }
      }
      if (extra.length) { next.other_spec = [String(next.other_spec ?? "").trim(), ...extra].filter(Boolean).join("\n"); filled.push("other_spec"); }
      setVals(next);
      if (v.roll_type) {
        const name = drawnRollerName(String(v.roll_type), rollerName);
        const hit = options.own.concat(options.client).find((x) => x.toLowerCase() === name.toLowerCase());
        if (hit) setRoller(hit); else { setRoller(ADD); setRollerNew(name); }
        filled.push("roll_type");
        // our coating for this roller, from the rate card, when it has just one
        const rr = rowsFor(name);
        if (rr.length === 1 && (!ourManual || !ourCoat)) setOurCoat(rr[0].coating);
      }
      if (v.qty !== undefined && (unsureKeys.includes("qty") || qtyVal === "1")) { setQtyVal(String(v.qty)); filled.push("qty"); }
      if (v.coating && !coating) { const c = String(v.coating); if (options.coatings.includes(c)) setCoating(c); else { setCoating(ADD); setCoatingNew(c); } filled.push("coating"); }
      setAiKeys(filled);
      setUnsureKeys(list[0].unsure.filter((k) => filled.includes(k)));
      let msg = `${filled.length} boxes filled from the drawing.`;
      if (list.length > 1 && onMoreRolls) {
        onMoreRolls(list.slice(1).map((x) => ({
          ...x.values, drawing_href: initial?.drawing_href, drawing_file: initial?.drawing_file,
          ai_keys: Object.keys(x.values), field_status: Object.fromEntries(x.unsure.map((k) => [k, "unsure"])),
        })));
        msg += ` The sheet shows ${list.length} rolls: ${list.length - 1} more roll block${list.length > 2 ? "s were" : " was"} added below.`;
      } else if (list.length > 1) msg += ` The sheet shows ${list.length} rolls: only the first is filled here.`;
      setReadMsg(msg + (j.usage ? ` (${j.usage.input + j.usage.output} tokens used)` : "") + (j.notes ? ` Drawing note: ${j.notes}` : ""));
    } catch (e) {
      setReadMsg(String((e as Error).message ?? e));
    } finally { setReading(false); }
  };
  const readRef = useRef(readNow); readRef.current = readNow;
  useEffect(() => {
    if (!bare || !initial?.drawing_href) return;
    const h = () => { const i = parseInt(prefix.replace(/\D/g, ""), 10) || 0; setTimeout(() => readRef.current(), i * 1200); };
    window.addEventListener("read-all-drawings", h);
    return () => window.removeEventListener("read-all-drawings", h);
  }, [bare, initial?.drawing_href, prefix]);

  // ---- one dimension box -------------------------------------------------------------------------------------------
  const dim = (k: FieldKey) => {
    const f = FIELDS.find((x) => x.key === k)!;
    const typed = vals[k] ?? "";
    // a pipe dia that still holds the roller dia is the roller dia read from the drawing, not a pipe size: it counts as empty
    const empty = !typed.trim() || (k === "shell_od" && typed.trim() === (vals.dia ?? "").trim());
    const auto = empty ? autoFor(k) : null;
    const v = auto ?? typed;
    const na = manualNa.includes(k) || (t[k] === "na" && !v && !forced.includes(k));
    const missing = flags && !na && t[k] === "need" && !v.trim();
    const tone: Tone = na ? (flags ? "na" : "none") : aiKeys.includes(k) ? (unsureKeys.includes(k) ? "check" : "drawing") : missing ? "missing" : "none";
    return (
      <Field key={k} label={f.label} tone={tone} wide={LONG.includes(k)}
        extra={na
          ? <button type="button" className="text-[10.5px] text-stone-950 underline" onClick={() => { if (manualNa.includes(k)) toggleNa(k); else setForced((p) => [...p, k]); }}>fill in</button>
          : <button type="button" className="text-[10.5px] text-stone-800 underline opacity-0 transition group-hover:opacity-100 hover:text-stone-700" onClick={() => { toggleNa(k); setForced((p) => p.filter((x) => x !== k)); confirm(k); }}>not applicable</button>}>
        {na ? (
          <>
            <div className={`${box} ${BORDER.na} text-stone-800`}>—</div>
            {manualNa.includes(k) ? <input type="hidden" name={nm(`na_${k}`)} value="1" /> : null}
          </>
        ) : (
          <>
            <input name={nm(k)} value={v} inputMode={f.kind === "num" ? "decimal" : undefined}
              onChange={(e) => { setVals((p) => ({ ...p, [k]: e.target.value })); confirm(k); }}
              className={`${box} ${BORDER[tone]}`} />
            {(() => {
              if (k === "coating_thickness") {
                const rw = ourRow();
                return (
                  <>
                    <div className="mt-1 text-[11.5px] leading-snug text-stone-900">{auto !== null ? `from the rate card: our ${rw?.coating ?? ""} coating, ${rw?.thickness ?? ""} mm` : typed.trim() ? "given by the client" : "client has not said; choose our coating to fill it from the rate card"}</div>
                    <RateRef current={rw?.coating} onPick={(x) => { setVals((p) => ({ ...p, coating_thickness: x.thickness ?? "" })); setOurCoat(x.coating); setOurCoatNew(""); setOurManual(true); }}
                      rows={Object.entries(options.rateRows).flatMap(([n, rs]) => rs.map((x) => ({ roller: n, coating: x.coating, section: x.section, thickness: x.thickness, hardness: x.hardness })))} />
                  </>
                );
              }
              const c = fieldCalc(k, vals as Record<string, string>);
              return c ?<div className="mt-1 text-[11.5px] leading-snug tabular-nums text-stone-900">= {c}</div> : auto !== null && (k === "roll_material" || k === "construction") ? <div className="mt-1 text-[11.5px] text-stone-900">chosen by the rule above; type to change</div> : null;
            })()}
          </>
        )}
      </Field>
    );
  };

  // ---- the lower groups open by themselves only when they need attention -------------------------------------------
  const groupInfo = (g: string) => {
    const keys = FIELDS.filter((f) => f.group === g && f.key !== "coating" && f.key !== "coating_thickness").map((f) => f.key as FieldKey);
    const active = keys.filter((k) => !(manualNa.includes(k) || (t[k] === "na" && !(vals[k] ?? "") && !forced.includes(k))));
    const filled = active.filter((k) => (vals[k] ?? "").trim()).length;
    const missing = flags ? active.filter((k) => t[k] === "need" && !(vals[k] ?? "").trim()).length : 0;
    const ai = active.filter((k) => aiKeys.includes(k)).length;
    return { keys, active, filled, missing, ai, attention: missing > 0 || ai > 0 };
  };
  const GROUPS_LOWER = ["Pipe / Shell", "Hub / Flange", "Shaft", "Bearings", "Surface", "Other"] as const;

  const rollerTone: Tone = aiKeys.includes("roll_type") ? (unsureKeys.includes("roll_type") ? "check" : "drawing") : flags && unsureKeys.includes("roll_type") ? "name" : "none";
  const qtyTone: Tone = aiKeys.includes("qty") ? (unsureKeys.includes("qty") ? "check" : "drawing") : flags && unsureKeys.includes("qty") ? "check" : "none";
  const coatTone: Tone = aiKeys.includes("coating") ? "drawing" : flags && t.coating === "need" && !coating ? "missing" : "none";

  const body = (
    <>
      {!bare && enquiryId ? <input type="hidden" name="enquiry_id" value={enquiryId} /> : null}
      {!bare && initial?.id ? <input type="hidden" name="roll_id" value={initial.id} /> : null}
      {!bare && <input type="hidden" name="work" value={work} />}
      {bare && initial?.job_kind ? <input type="hidden" name={nm("job_kind")} value={String(initial.job_kind)} /> : null}

      {/* type of work (decided once by the parent when several rolls share one form) */}
      {!bare && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-[11.5px] font-medium text-stone-700">Type of work</span>
          {[{ v: "new_roll", l: "New roll" }, { v: "jobwork", l: "Jobwork" }].map((o) => (
            <button type="button" key={o.v} onClick={() => setWork(o.v)}
              className={`rounded-full border px-3 py-1 text-[13px] font-medium ${work === o.v ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white text-stone-800 hover:border-stone-600"}`}>{o.l}</button>
          ))}
          {work === "jobwork" && (
            <>
              <select name="work_kind" value={kind} onChange={(e) => setKind(e.target.value)} className={`${box} ${BORDER.none} !w-64`}>
                <option value="">Kind of jobwork…</option>
                {options.workKinds.map((k) => <option key={k} value={k}>{k}</option>)}
                <option value={ADD}>+ Add new…</option>
              </select>
              {kind === ADD && <input name="work_kind_new" value={kindNew} onChange={(e) => setKindNew(e.target.value)} placeholder="Type the kind of work" className={`${box} ${BORDER.none} !w-56`} />}
            </>
          )}
        </div>
      )}

      {/* the drawing: open it, or read it again */}
      {initial?.drawing_href && (
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <a href={initial.drawing_href} target="_blank" className="rounded-md bg-white px-2 py-1 font-medium text-stone-900 ring-1 ring-stone-200 hover:bg-red-50">📎 Open drawing{initial.drawing_file ? ` · ${initial.drawing_file}` : ""}</a>
          <button type="button" onClick={readNow} disabled={reading} className="text-[12px] text-sky-700 underline hover:text-sky-900 disabled:opacity-60">{reading ? "Reading…" : "Read with AI"}</button>
          {!reading && /fail|could not|not found|not set|too large|only pdf|rate limit/i.test(readMsg) && <span className="text-red-700">{readMsg.split(" Drawing note:")[0]}</span>}
        </div>
      )}

      {/* what the roll is: one box each, filled for you; change by choosing from the list or typing your own */}
      <div className="grid gap-x-4 gap-y-3 md:grid-cols-4">
        <Field label="Roller type" tone="none">
          <input value={rollerName} list={nm("rollers")} onChange={(e) => setRollerText(e.target.value)} placeholder="Choose or type" autoComplete="off" className={`${box} ${BORDER.none}`} />
          <datalist id={nm("rollers")}>{options.own.concat(options.client).map((n) => <option key={n} value={n} />)}</datalist>
          <input type="hidden" name={nm("roller")} value={roller} />
          <input type="hidden" name={nm("roller_new")} value={rollerNew} />
        </Field>
        <Field label="Quantity" tone="none">
          <input name={nm("qty")} type="number" min={1} value={qtyVal} onChange={(e) => { setQtyVal(e.target.value); confirm("qty"); }} className={`${box} ${BORDER.none}`} />
        </Field>
        {t.coating !== "na" ? (
          <>
            <Field label="Client's coating" tone="none">
              <input value={coating === ADD ? coatingNew : coating} list={nm("coatings")} onChange={(e) => setCoatingText(e.target.value)} placeholder="As the client said" autoComplete="off" className={`${box} ${BORDER.none}`} />
              <datalist id={nm("coatings")}>{options.coatings.map((c) => <option key={c} value={c} />)}</datalist>
              <input type="hidden" name={nm("coating")} value={coating} />
              <input type="hidden" name={nm("coating_new")} value={coatingNew} />
            </Field>
            <Field label="Our coating" tone="none">
              {(() => {
                const rr = rowsFor(rollerName);
                const list = rr.length ? rr.map((r) => r.coating) : options.coatings;
                const r = rr.find((x) => x.coating === ourCoat) ?? (rr.length === 1 ? rr[0] : undefined);
                const bits = r ? [r.section, r.thickness ? `${r.thickness} mm coat` : null, r.hardness].filter(Boolean) : [];
                return (
                  <>
                    <input value={ourCoat === ADD ? ourCoatNew : ourCoat} list={nm("ourcoats")} onChange={(e) => setOurText(e.target.value)} autoComplete="off"
                      placeholder={rr.length > 1 ? rr.map((x) => x.coating).join(" / ") : "From your rate card"} className={`${box} ${BORDER.none}`} />
                    <datalist id={nm("ourcoats")}>{list.map((c) => <option key={c} value={c} />)}</datalist>
                    <input type="hidden" name={nm("ourcoat")} value={ourCoat} />
                    <input type="hidden" name={nm("ourcoat_new")} value={ourCoatNew} />
                    {bits.length > 0 && <div className="mt-1 text-[11px] text-stone-900">{bits.join(" · ")}</div>}
                    <RateRef current={ourCoat} onPick={(x) => { setOurCoat(x.coating); setOurCoatNew(""); setOurManual(true); }}
                      rows={Object.entries(options.rateRows).flatMap(([k, rs]) => rs.map((x) => ({ roller: k, coating: x.coating, section: x.section, thickness: x.thickness, hardness: x.hardness })))} />
                  </>
                );
              })()}
            </Field>
          </>
        ) : <input type="hidden" name={nm("coating")} value="" />}
      </div>

      {/* every section is a card that folds; a card shows what it works out (kg) and the working under its boxes */}
      {(() => {
        const isNew = work === "new_roll";
        const rm = vals.roll_material ?? "";
        const wk = workings({ dia: vals.dia ?? "", fl: vals.fl ?? "", thk: vals.shell_thk ?? "", od: vals.shell_od ?? "", shaftDia: vals.shaft_od ?? "", jLens: vals.journal_lens ?? "", shaftLen: vals.shaft_len ?? "",
          material: /cast|\bci\b|iron/i.test(rm) ? "ci" : /steel/i.test(rm) ? "steel" : "", constr: vals.construction ?? "", shellMat: vals.shell_material ?? "", bearingNo: vals.bearing_no ?? "", roller: rollerName, marginPct: "40", coatThk: vals.coating_thickness ?? "" });
        const kg = (x: number) => (x > 0 ? `${Math.round(x).toLocaleString("en-IN")} kg` : "");
        const TONE: Record<string, [string, string]> = {
          main: ["bg-indigo-50", "border-indigo-300"], "Pipe / Shell": ["bg-teal-50", "border-teal-300"], "Hub / Flange": ["bg-orange-50", "border-orange-300"], Shaft: ["bg-emerald-50", "border-emerald-300"],
          Bearings: ["bg-stone-100", "border-stone-300"], Surface: ["bg-sky-50", "border-sky-300"], Price: ["bg-rose-50", "border-rose-300"], Other: ["bg-stone-100", "border-stone-300"],
        };
        const card = (key: string, title: string, right: string, open: boolean, body: React.ReactNode) => {
          const [bg, line] = TONE[key] ?? TONE.Other;
          return (
            <details key={key} open={open} className={`group overflow-hidden rounded-xl border bg-white ${line}`}>
              <summary className={`flex cursor-pointer list-none flex-wrap items-center gap-2 px-3 py-2.5 [&::-webkit-details-marker]:hidden ${bg}`}>
                <span className="text-stone-700 transition group-open:rotate-90">▸</span>
                <span className="text-[15px] font-bold text-stone-950">{title}</span>
                <span className="ml-auto text-[12.5px] font-semibold tabular-nums text-stone-950">{right}</span>
              </summary>
              <div className={`border-t ${line}`}>{body}</div>
            </details>
          );
        };
        const working = (all: string[]) => { const lines = all.filter((l) => !/^(Weight|Amount|Rate|Flange weight|Hub weight)/.test(l)); return (lines.length ? <div className="mx-3 mb-3 space-y-0.5 rounded-md bg-stone-50 px-3 py-2 text-[12px] leading-relaxed tabular-nums text-stone-950">{lines.map((l, i) => <div key={i}>{l}</div>)}</div> : null); };
        // only the boxes that matter for this job are drawn; the others are simply not there
        const isNa = (k: FieldKey) => manualNa.includes(k) || (t[k] === "na" && !(vals[k] ?? "").trim() && !forced.includes(k));
        const fields = (keys: FieldKey[]) => {
          const on = keys.filter((k) => !isNa(k));
          return (
            <>
              {on.length > 0 && <div className="grid gap-x-4 gap-y-3 p-3 md:grid-cols-3">{on.map(dim)}</div>}
              {keys.filter((k) => manualNa.includes(k)).map((k) => <input key={k} type="hidden" name={nm(`na_${k}`)} value="1" />)}
            </>
          );
        };
        const picked = crit.decided || /cast|iron|steel/i.test(vals.roll_material ?? "");
        const hubTitle = !picked ? "Hub · Plate · Gudgeon (steel) or Flange (cast iron)" : wk.ci ? "Flange (cast iron, bolted)" : "Hub · Plate · Gudgeon (steel, shrink-fitted)";
        return (
          <>
            {card("main", "Main sizes", [vals.dia ? `Ø ${vals.dia}` : "", vals.fl ? `× ${vals.fl} mm` : ""].join(" "), true, <>{fields(["dia", "fl", "oal", "coating_thickness"])}</>)}
            <input type="hidden" name={nm("rate_sqcm")} value={vals.rate_sqcm ?? ""} />
            <input type="hidden" name={nm("price_each")} value={vals.price_each ?? ""} />
            {GROUPS_LOWER.map((g) => {
              const info = groupInfo(g);
              // a section with nothing that applies to this job (pipe, hub, shaft on a re-coating job) is one grey line that says so
              if (info.active.length === 0) return null;
              const open = info.missing > 0 || (isNew && (g === "Pipe / Shell" || g === "Hub / Flange" || g === "Shaft"));
              if (g === "Pipe / Shell") return card(g, g, `${info.filled} filled`, open, <>{fields(info.keys)}{isNew && working(wk.pipe)}</>);
              if (g === "Hub / Flange") return card(g, hubTitle, !picked ? "not picked yet" : (wk.ci ? "Cast iron" : "Steel"), true, (
                <>
                  <div className="px-3 pt-3 text-[12px] text-stone-950">
                    <MaterialWhy noRates list={crit.list} suggest={crit.suggest} why={crit.why} decided={crit.decided}
                      chosen={/cast|\bci\b|iron/i.test(vals.roll_material ?? "") ? "ci" : /steel/i.test(vals.roll_material ?? "") ? "steel" : ""}
                      onPick={(m) => setVals((p) => ({ ...p, roll_material: m === "ci" ? "Cast iron" : "Steel", construction: m === "ci" ? "Flange, bolted" : "Hub (gudgeon / plate), shrink-fitted" }))} />
                  </div>
                  {fields(info.keys.filter((k) => k !== "hub_od"))}
                  <div className="px-3 pb-2">{(!picked || !wk.ci) && <SheetRef kind="hub" pipeOd={fieldValue("shell_od", vals as Record<string, string>) ?? 0} dia={Number(vals.dia) || 0} bearing={vals.bearing_no ?? ""} />}{(!picked || wk.ci) && <SheetRef kind="flange" pipeOd={0} dia={Number(vals.dia) || 0} bearing={vals.bearing_no ?? ""} />}</div>
                  <input type="hidden" name={nm("hub_od")} value={vals.hub_od ?? ""} />
                  {isNew && working(wk.hub)}
                </>
              ));
              if (g === "Shaft") return card(g, g, `${info.filled} filled`, open, <>{fields(info.keys)}{isNew && working(wk.shaft)}</>);
              return card(g, g, `${info.filled} filled${info.missing > 0 ? ` · ${info.missing} missing` : ""}`, open, fields(info.keys));
            })}
          </>
        );
      })()}
      {!bare && (
        <div className="flex items-center gap-3">
          <button className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700">{submitLabel}</button>
          <button type="button" onClick={() => setFlagsState((x) => !x)} className="text-[12px] text-stone-950 underline">{flagsState ? "Hide what is missing" : "Show what is missing"}</button>
        </div>
      )}
    </>
  );
  return bare ? <div className="space-y-4">{body}</div> : <form action={action} className="space-y-4">{body}</form>;
}
