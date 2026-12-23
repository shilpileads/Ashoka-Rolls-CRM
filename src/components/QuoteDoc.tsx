"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import "./costdash/cd.css";
import { Combo } from "./costdash/parts";
import NewRollerForm from "./costdash/NewRollerForm";
import type { RateLine } from "@/lib/costDash/types";
import { isMicron, upperEnd } from "@/lib/costDash/newRoll";
import CostSheet from "@/components/CostSheet";
import { coatingAmount, type NewRollCost } from "@/lib/costing";
import { RULES, coatAllowFor, materialCriteria, sheetCost } from "@/lib/costRules";
import RateRef from "@/components/RateRef";
import MaterialWhy from "@/components/MaterialWhy";
import { saveQuote } from "@/lib/actions";
import { usdFmt } from "@/lib/currency";

type Rate = { id: number; work_type: string; roll_type: string; coating: string; min_rate: string; std_rate: string };
type Roll = { id: number; our_coating?: string | null; roll_type: string | null; coating: string | null; qty: number; dia: number | null; fl: number | null; shell_od: number | null; shell_thk: number | null; bearing_no: string | null; bearing_centre: number | null; shaft_od?: number | null; shaft_len?: number | null; journal_lens?: string | null; construction?: string | null; shell_material?: string | null; roll_material?: string | null;
  rate_sqcm?: number | null; price_each?: number | null; dyn_balancing?: string | null; coating_thickness?: string | null; hardness?: string | null; other_spec?: string | null };
type Steel = { kind: string; label: string; rs_per_kg: number };
type Unit = { id: number; name: string; address: string; gst_no: string; email?: string | null };
type Kind = "new" | "coat" | "grind" | "repair" | "custom";

interface DL {
  key: number; kind: Kind; roll_id: number | null; roller: string; coating: string; dia: string; fl: string; qty: string;
  rateMode: "std" | "min" | "manual"; rate: string; price: string; usd?: string; extra: string[]; desc: string; camber: string;
  od: string; thk: string; bearingNo: string; bearingCentre: string; costOpen: boolean;
  pipeLen: string; pipeRate: string; castingKg: string; castingRate: string; shaftDia: string; shaftLen: string; shaftRate: string;
  machining: string; sub1: string; sub2: string; sub3: string; sub4: string; marginPct: string;
  coatAllow: string; shaftTol: string; jLens: string; material: string; constr: string; drawConstr: string; shellMat: string; coatThk: string;
  /** wording after "Coating" in the heading, e.g. "along with one pair of Bearing Housing & Bracket" */
  titleTail?: string;
  /** "A" / "B" / "C": one of the options offered; none = an ordinary line */
  opt?: string;
  /** the whole description as typed by hand; undefined = built automatically from the boxes above */
  descOv?: string;
  /** a text-only row (for example the heading "Option A" or "OR"): printed in the table with no number, quantity or price */
  textOnly?: boolean;
  /** the roller was picked by the app from this company's earlier enquiry (shown as a suggestion to check) */
  guessed?: boolean;
  /** the roller and coating came from the costing's rate-card pick */
  picked?: boolean;
}

/** What the costing dashboard worked out for one roller line (taken from the saved costing). The quotation starts from these numbers. */
export interface CostingLite {
  roll_id: number | null; kind: "new_roll" | "job_work"; total: number | null; line: { roller: string; coating: string; thickness?: string | null } | null;
  od: number | null; pt: number | null; shaftOd: number | null; coatRate: number | null;
  dia: number | null; fl: number | null; qty: number | null; coatThk: number | null; shaftLen: number | null; bearingNo: string; bearingCentre: number | null; pipeMetal: string; pipeCI?: boolean;
  flags: [boolean, boolean, boolean] | null; grindRate: number | null; repairCost: number | null; repairType: string | null; sides: number | null; cambering: string;
}

export interface DocProps {
  enquiryId: number; reviseOf: number | null; reviseNo: string | null;
  enquiryType: string; workKind: string;
  prefix: string; nextNumber: number; fromTxn?: boolean;
  rolls: Roll[]; rates: Rate[]; steel: Steel[]; units: Unit[];
  /** the exchange rate used on the last USD quotation */
  lastFx?: string;
  clientName: string; billNames: string[]; addresses: { label: string; place: string }[]; addressPlace: string;
  attn: string; salutation: string; unitId: number | null; unitWhy: string;
  people: { name: string; phone: string | null }[]; salesDefault: string;
  stored?: { description: string; qty: number; unit_price: number; roll_id: number | null }[];
  /** names to suggest under "Kind Attn.": the contacts, and who it went to before (quotations, PIs, mails) */
  attnOptions?: { name: string; note: string }[];
  /** roller names from this company's earlier enquiries (used only to suggest a roller when the enquiry itself names none) */
  clientRolls?: { roll_type: string; dia: number | null }[];
  /** the costing sheet's rate card and, for each enquiry roll, the line the costing would pick: the quotation uses the same list and the same pick */
  costRateCard?: RateLine[];
  rollLines?: Record<number, number | null>;
  /** which manufacturing points the costing calls for (Cast iron pipe: flange only; Steel pipe: gudgeons and journals) */
  mfgNeed?: { flg: boolean; gud: boolean; jour: boolean; ciOnly: boolean; steelOnly: boolean; flgText: string; gudText: string };
  /** saved costings of this enquiry's roller lines: a new quotation takes its price and rates from them */
  costings?: CostingLite[];
  termsHint?: { delivery?: string | null; payment?: string | null; validity?: string | null } | null;
  /** set when an unsent quotation is being edited in place: saving updates it, never makes a second one */
  editId?: number | null; editNo?: string | null;
  /** the full state of a saved quotation (edit) or of the one being revised (copy) */
  snapshot?: Snap | null;
  savedBanner?: { pdf: string; page: string } | null;
  /** a revision: ask what is being changed (kept with the revision, shown in the list of versions) */
  askReason?: boolean; revisionReason?: string;
}

export type Snap = Partial<{
  lines: DL[]; terms: Record<string, { on: boolean; v: string }>; mfg: Record<string, { on: boolean; v: string }>; balNote: { on: boolean; v: string }; extraTerm: string; notes: string;
  sales: string; salesPhone: string; billName: string; addrPlace: string; showAddr: boolean; attn: string; attnOn: boolean; salutation: string; unitId: number | null; date: string;
  currency: string; fx: string; moreSales: { name: string; phone: string }[]; introText: string; closingText: string; freeBlocks: { id: number; at: string; text: string }[];
}>;

const OWN = "__own__";
const norm = (x: string | null | undefined) => (x ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const same = (a: string | null | undefined, b: string | null | undefined) => !!a && !!b && norm(a) === norm(b);
// the first number in what was typed, so "Rs 10", "₹10", "10/-" and "1,25,000" all work
const num = (s: string) => { const m = String(s).replace(/,/g, "").match(/-?\d+(?:\.\d+)?|-?\.\d+/); return m ? parseFloat(m[0]) : 0; };
const inr = (v: number) => Math.round(v).toLocaleString("en-IN");
const FIELD = "rounded border border-stone-300 bg-white px-2 py-1 text-[13px] text-stone-950 placeholder:text-stone-700 focus:border-red-500 focus:outline-none";

const blank = (key: number, kind: Kind): DL => ({
  key, kind, roll_id: null, roller: "", coating: "", dia: "", fl: "", qty: "1", rateMode: "std", rate: "", price: "", extra: [], desc: "", camber: "",
  od: "", thk: "", bearingNo: "", bearingCentre: "", costOpen: kind === "new", titleTail: "",
  pipeLen: "", pipeRate: "", castingKg: "", castingRate: "", shaftDia: "", shaftLen: "", shaftRate: "", machining: "", sub1: "", sub2: "", sub3: "", sub4: "", marginPct: "40",
  coatAllow: "", shaftTol: "", jLens: "", material: "", constr: "", drawConstr: "", shellMat: "", coatThk: "",
});

/** A quotation that came in from a PDF is stored as plain text. If it reads like one of ours (New <roll> With <coating> Coating / Complete to Size : Dia x FL / bearing / shell),
 *  it is opened in the same roll form as a quotation made here, with its manufacturing points filled in too. */
function structureStored(stored: { description: string; qty: number; unit_price: number; roll_id: number | null }[]): { lines: (DL | null)[]; mfg: Partial<Record<"pipe" | "gud" | "flg" | "jour" | "bal", string>> } {
  const mfg: Partial<Record<"pipe" | "gud" | "flg" | "jour" | "bal", string>> = {};
  const lines = stored.map((st, i): DL | null => {
    const rows = st.description.split("\n").map((x) => x.trim()).filter(Boolean);
    const m = /^New\s+(.+?)\s+With\s+(.+?)\s+Coating\b[\s,.-]*(.*)$/i.exec(rows[0] ?? "");
    const size = /Dia\s*([\d.]+)\s*[xX×]\s*([\d.]+)/i.exec(rows.find((r) => /Complete to Size/i.test(r)) ?? "");
    if (!m || !size) return null;
    const l = blank(i + 1, "new");
    l.roll_id = st.roll_id; l.roller = m[1]; l.coating = m[2]; l.titleTail = m[3] ?? ""; l.dia = size[1]; l.fl = size[2]; l.qty = String(st.qty); l.price = String(st.unit_price);
    const val = (r: string) => r.replace(/^[^:]*:\s*/, "").replace(/\s*mm\.?\s*$/i, "").replace(/\.$/, "").trim();
    for (const r of rows.slice(1)) {
      if (/Complete to Size/i.test(r) || /^Manufacturing\s*&\s*Design/i.test(r)) continue;
      if (/^Bearing No/i.test(r)) l.bearingNo = r.replace(/^[^:]*:\s*/, "").trim();
      else if (/^Bearing Cent/i.test(r)) l.bearingCentre = val(r);
      else if (/^Shell Thickness/i.test(r)) l.thk = val(r);
      else if (/^Shell (Dia|OD)/i.test(r)) l.od = val(r);
      else if (/^Manufactured with/i.test(r)) mfg.pipe = r.replace(/^Manufactured with\s*/i, "").trim();
      else if (/^Fitted with/i.test(r)) { const v = r.replace(/^Fitted with\s*/i, "").trim(); if (/gudgeon/i.test(v)) mfg.gud = v; else if (/flange/i.test(v)) mfg.flg = v; else mfg.jour = v; }
      else if (/^Dynamic(ally)? Balance/i.test(r)) mfg.bal = r.trim();
      else l.extra.push(r);
    }
    return l;
  });
  return { lines, mfg };
}

const DEFAULT_INTRO = "With reference to the discussion, we had with your good self, we are pleased to quote our best rates for following Rolls as below:-";
const DEFAULT_CLOSING = "We appreciate the opportunity to quote and look forward to your valuable order.";
const VALIDITY = ["15 Days.", "7 Days.", "30 Days."];
const GST_OPTS = ["18% Extra", "18% Inclusive", "Exempt"];
const MFG_PIPE = ["M.S. Seamless Pipe.", "C.I. Pipe"];
const MFG_FLANGE = ["C.S Bolted Flange", "C.I. Bolted Flange"];
const MFG_GUDGEON = ["C I Hub/Gudgeons,", "C.I. Hub/Gudgeons", "C.S Hub/Gudgeons"];
/** the older wording of the same lines: read as the current one */
const OLD_GUDGEON: Record<string, string> = { "C I Gudgeons,": "C I Hub/Gudgeons,", "C.I. Gudgeons": "C.I. Hub/Gudgeons", "C.S Gudgeons": "C.S Hub/Gudgeons" };
const MFG_JOURNAL = ["EN-9 Journals", "EN-8 Shaft", "EN-9 Shaft"];
const MFG_BALANCE = ["Dynamically Balance as required", "Dynamic Balance as required"];

/** A line of the document that can be taken out with a cross and put back from the strip below. */
function Cross({ onClick }: { onClick: () => void }) {
  return <button type="button" onClick={onClick} title="Take this out" className="ml-1 rounded px-1.5 text-[15px] leading-none text-stone-800 hover:bg-red-50 hover:text-red-600">×</button>;
}

/** A choice from the usual wordings, or your own. */
function Pick({ value, options, onChange, width = "w-full" }: { value: string; options: string[]; onChange: (v: string) => void; width?: string }) {
  const known = options.includes(value) || value === "";
  const [own, setOwn] = useState(!known);
  return (
    <span className={`inline-flex ${width} flex-col gap-1`}>
      <select value={own ? OWN : value} onChange={(e) => { if (e.target.value === OWN) { setOwn(true); } else { setOwn(false); onChange(e.target.value); } }} className={FIELD}>
        <option value="">— choose —</option>
        {options.map((o) => <option key={o} value={o}>{o}</option>)}
        <option value={OWN}>Other, type my own…</option>
      </select>
      {own && <input value={options.includes(value) ? "" : value} onChange={(e) => onChange(e.target.value)} placeholder="Type it" className={FIELD} />}
    </span>
  );
}

export default function QuoteDoc(p: DocProps) {
  // ---- the rate card, as lists to choose from
  const recoat = useMemo(() => p.rates.filter((r) => r.work_type === "Recoating"), [p.rates]);
  const rollersFor = (k: Kind): string[] => {
    const w = k === "grind" ? "Grinding" : k === "repair" ? "Repair" : "Recoating";
    return [...new Set(p.rates.filter((r) => r.work_type === w).map((r) => r.roll_type))];
  };
  const rowsFor = (k: Kind, roller: string) => {
    const mine = p.rates.filter((r) => r.work_type === (k === "grind" ? "Grinding" : k === "repair" ? "Repair" : "Recoating"));
    const exact = mine.filter((r) => same(r.roll_type, roller));
    if (exact.length || !roller.trim()) return exact;
    // a short name such as "BDR Roll" means every rate-card roll that carries all its words ("Press Top Roll - BDR", "Press Bottom Roll - BDR")
    const words = roller.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && w !== "roll" && w !== "rolls");
    const has = (ws: string[]) => mine.filter((r) => { const t = (r.roll_type ?? "").toLowerCase().split(/[^a-z0-9]+/); return ws.every((w) => t.includes(w)); });
    const all = words.length ? has(words) : [];
    if (all.length) return all;
    // no rate-card roll has every word (a "Touch BDR Roll" is not a press roll): the capital-letter code alone, such as BDR, still says which coatings apply
    const codes = (roller.match(/\b[A-Z]{2,5}\b/g) ?? []).map((c) => c.toLowerCase());
    return codes.length ? has(codes) : [];
  };
  /** the rate-card rollers that carry every word of a name written by a client ("BDR press roll" -> "Press Top Roll - BDR", "Press Bottom Roll - BDR"); none when the name is already an exact rate-card name */
  const rollerCands = (k: Kind, name: string): string[] => {
    const all = rollersFor(k);
    if (!name.trim() || all.some((r) => same(r, name))) return [];
    const ws = name.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && w !== "roll" && w !== "rolls" && w !== "roller");
    if (!ws.length) return [];
    return all.filter((r) => { const t = (r ?? "").toLowerCase().split(/[^a-z0-9]+/); return ws.every((w) => t.includes(w)); });
  };
  /** when the roller is still empty: the rate-card rollers this company's earlier enquiries point to (the same diameter first), as suggestions only */
  const rollerGuess = (l: DL): string[] => {
    if (l.roller.trim() || l.kind === "custom") return [];
    const kind = l.kind === "new" ? "coat" : l.kind, all = rollersFor(kind), out: string[] = [];
    const prior = [...(p.clientRolls ?? [])].sort((x, y) => Number(num(l.dia) > 0 && y.dia === num(l.dia)) - Number(num(l.dia) > 0 && x.dia === num(l.dia)));
    for (const r of prior) {
      const exact = all.find((n) => same(n, r.roll_type));
      for (const n of exact ? [exact] : rollerCands(kind, r.roll_type)) if (!out.includes(n)) out.push(n);
      if (out.length >= 4) break;
    }
    return out.slice(0, 4);
  };
  /** the costing rate-card line a quotation line stands on: the same roller and coating, else the first line of that roller */
  const rcExact = (l: DL) => (p.costRateCard ?? []).findIndex((x) => same(x.roller, l.roller) && same(x.coating, l.coating));
  const rcRoller = (l: DL) => { const a = rcExact(l); return a >= 0 ? a : (p.costRateCard ?? []).findIndex((x) => same(x.roller, l.roller)); };
  const coatingsFor = (l: DL): string[] => {
    if (l.kind === "new") {
      // the coatings we apply on this type of roll, as for a re-coating job; with no roller chosen yet (or none on the rate card) all of them
      const mine = l.roller ? rowsFor("coat", l.roller).map((r) => r.coating).filter((c) => c && c !== "NA") : [];
      return [...new Set(mine.length ? mine : recoat.map((r) => r.coating).filter((c) => c && c !== "NA"))];
    }
    return [...new Set(rowsFor(l.kind, l.roller).map((r) => r.coating).filter((c) => c && c !== "NA"))];
  };
  const rateRow = (l: DL) => rowsFor(l.kind === "new" ? "coat" : l.kind, l.roller).find((r) => same(r.coating, l.coating)) ?? (rowsFor(l.kind === "new" ? "coat" : l.kind, l.roller).length === 1 ? rowsFor(l.kind === "new" ? "coat" : l.kind, l.roller)[0] : undefined);

  // ---- lines, first filled from the enquiry
  // a roller with no coating thickness from the enquiry or a costing gets the rate card's thickness for its roller and coating ("Coating Thickness : 18 mm"); an upper end of a range, as the costing sheet does
  const thkFromCard = (l: DL, L: RateLine | undefined): Partial<DL> => {
    if (!L?.thickness || (l.kind !== "new" && l.kind !== "coat")) return {};
    if (l.extra.some((x) => /^\s*coating thickness/i.test(x))) return {};
    const t = upperEnd(L.thickness); if (t == null) return {};
    return { coatThk: l.coatThk.trim() ? l.coatThk : String(t), extra: [...l.extra, `Coating Thickness : ${isMicron(L.thickness) ? String(L.thickness).trim() : `${t} mm`}`] };
  };
  const withCardThk = (ls: DL[]): DL[] => ls.map((l) => { const i = rcExact(l); return i >= 0 ? { ...l, ...thkFromCard(l, p.costRateCard?.[i]) } : l; });
  // ---- a saved costing feeds the new quotation: price each for a new roller; rate / cost per section for job work
  const withCost = (ls: DL[]): DL[] => {
    const cs = p.costings ?? [];
    if (!cs.length) return ls;
    const out: DL[] = [];
    for (const l of ls) {
      const c = cs.find((x) => x.roll_id === l.roll_id) ?? (cs.length === 1 && cs[0].roll_id == null ? cs[0] : undefined);
      if (!c) { out.push(l); continue; }
      if (c.kind === "new_roll") {
        const n: DL = { ...l, kind: "new" };   // this line was costed as a new roller, whatever the other lines are
        if (c.line) { n.roller = c.line.roller; n.coating = c.line.coating; }   // the costing sheet's roller line is the one used
        if (c.coatRate != null) { n.rate = String(c.coatRate); n.rateMode = "manual"; }
        // the numbers on the costing sheet (what was typed there included) always win over what the enquiry said
        if (c.dia != null) n.dia = String(c.dia);
        if (c.fl != null) n.fl = String(c.fl);
        if (c.qty != null && c.qty > 0) n.qty = String(c.qty);
        if (c.coatThk != null) {
          n.coatThk = String(c.coatThk);
          // the spec line carried over from the enquiry ("Coating Thickness : 8 mm") follows the costing too
          const t = `Coating Thickness : ${isMicron(c.line?.thickness) ? String(c.line?.thickness).trim() : `${c.coatThk} mm`}`;
          n.extra = n.extra.some((x) => /^\s*coating thickness/i.test(x)) ? n.extra.map((x) => (/^\s*coating thickness/i.test(x) ? t : x)) : [...n.extra, t];
        }
        if (c.od != null) n.od = String(c.od);
        if (c.pt != null) n.thk = String(c.pt);
        if (c.shaftOd != null) n.shaftDia = String(c.shaftOd);
        if (c.shaftLen != null) n.shaftLen = String(c.shaftLen);
        if (c.bearingNo.trim()) n.bearingNo = c.bearingNo.trim();
        if (c.bearingCentre != null) n.bearingCentre = String(c.bearingCentre);
        if (c.pipeMetal) n.shellMat = c.pipeMetal;
        if (c.total != null) n.price = String(Math.round(c.total));
        out.push(n);
        continue;
      }
      // job work: the size and quantity on the costing sheet win too
      const l0: DL = { ...l, ...(c.dia != null ? { dia: String(c.dia) } : {}), ...(c.fl != null ? { fl: String(c.fl) } : {}), ...(c.qty != null && c.qty > 0 ? { qty: String(c.qty) } : {}) };
      const f = c.flags;
      if (!f || (!f[0] && !f[1] && !f[2])) { out.push(l0.kind === "new" ? { ...l0, kind: "coat" } : l0); continue; }
      const cam = l0.camber || c.cambering;
      if (f[0]) out.push({ ...l0, kind: "coat", coating: c.line?.coating ?? l0.coating, roller: l0.roller || c.line?.roller || "", rateMode: "manual", rate: c.coatRate != null ? String(c.coatRate) : l0.rate, price: c.coatRate != null && num(l0.dia) && num(l0.fl) ? String(Math.round(num(l0.dia) * num(l0.fl) * c.coatRate / 100)) : "", camber: cam });
      if (f[1]) out.push({ ...l0, kind: "grind", coating: "", rateMode: "manual", rate: c.grindRate != null ? String(c.grindRate) : "", price: c.grindRate != null && num(l0.dia) && num(l0.fl) ? String(Math.round(num(l0.dia) * num(l0.fl) * c.grindRate / 100)) : "", camber: cam, extra: [] });
      if (f[2]) out.push({ ...l0, kind: "repair", coating: "", price: c.repairCost != null ? String(Math.round(c.repairCost)) : "", camber: "", extra: [c.repairType ? `${c.repairType}${c.sides ? `, ${c.sides} side${c.sides > 1 ? "s" : ""}` : ""}` : ""].filter(Boolean) });
    }
    return out.map((l, i) => ({ ...l, key: i + 1 }));
  };
  const [lines, setLines] = useState<DL[]>(() => {
    // a line saved earlier does not carry what the drawing said about the pipe, shaft and construction: take it from the enquiry's roll
    const withRoll = (l: DL): DL => {
      const r = p.rolls.find((x) => x.id === l.roll_id) ?? (p.rolls.length === 1 ? p.rolls[0] : undefined);
      if (!r) return l;
      const fill = (cur: string, v: string | number | null | undefined) => (cur.trim() ? cur : v ? String(v) : "");
      return { ...l, shellMat: fill(l.shellMat, r.shell_material), drawConstr: fill(l.drawConstr, r.construction), jLens: fill(l.jLens, r.journal_lens), shaftDia: fill(l.shaftDia, r.shaft_od),
        bearingNo: fill(l.bearingNo, r.bearing_no), bearingCentre: fill(l.bearingCentre, r.bearing_centre), coatThk: fill(l.coatThk, (/\d+(?:\.\d+)?/.exec(r.coating_thickness ?? "") ?? [""])[0]) };
    };
    if (p.snapshot?.lines?.length) { const mk = (): DL[] => p.snapshot!.lines!.map((l, i) => {
      // a revision starts from the saved quotation, but the hardness printed is the one of the rate card line the costing now picks (a wrong figure read from the enquiry stays out)
      const rc = l.roll_id != null && p.rollLines?.[l.roll_id] != null ? p.costRateCard?.[p.rollLines[l.roll_id] as number] : undefined;
      const extra = rc?.hardness && (l.kind === "new" || l.kind === "coat") ? (l.extra ?? []).map((x) => (/^\s*hardness\s*:/i.test(x) ? `Hardness : ${rc.hardness}` : x)) : l.extra;
      return withRoll({ ...blank(i + 1, l.kind), ...l, ...(extra ? { extra } : {}), key: i + 1 });
    });
      // a revision takes the costing now in use (price, rates, sizes), not the figures of the quotation it revises; editing a saved draft keeps what it has
      return p.reviseOf ? withCost(mk()) : mk(); }
    if (p.stored?.length) {
      const st = structureStored(p.stored).lines;
      return p.stored.map((s, i) => withRoll(st[i] ?? { ...blank(i + 1, "custom"), roll_id: s.roll_id, desc: s.description, qty: String(s.qty), price: String(s.unit_price) }));
    }
    const newRoll = p.enquiryType === "new_roll";
    const grind = /grind/i.test(p.workKind) && !/coat/i.test(p.workKind);
    // an enquiry with no roller saved on it, but a costing sheet made: the roller comes from the costing
    if (!p.rolls.length) {
      const own = (p.costings ?? []).filter((c) => c.roll_id == null);
      if (own.length) return withCardThk(withCost(own.map((c, i) => blank(i + 1, c.kind === "new_roll" ? "new" : "coat"))));
    }
    return withCardThk(withCost(p.rolls.map((r, i) => {
      const l = blank(i + 1, newRoll ? "new" : grind ? "grind" : "coat");
      l.roll_id = r.id; l.roller = r.roll_type ?? ""; l.qty = String(r.qty || 1); l.dia = r.dia ? String(r.dia) : ""; l.fl = r.fl ? String(r.fl) : "";
      l.od = r.shell_od ? String(r.shell_od === (r.dia ?? 0) - 2 * RULES.coatAllowEach && r.dia ? r.dia - 2 * coatAllowFor((/\d+(?:\.\d+)?/.exec(r.coating_thickness ?? "") ?? [""])[0]) : r.shell_od) : ""; l.thk = r.shell_thk ? String(r.shell_thk) : ""; l.bearingNo = r.bearing_no ?? ""; l.bearingCentre = r.bearing_centre ? String(r.bearing_centre) : "";
      l.shaftDia = r.shaft_od ? String(r.shaft_od) : ""; l.shaftLen = r.shaft_len ? String(r.shaft_len) : ""; l.jLens = r.journal_lens ?? ""; l.constr = r.construction ?? ""; l.drawConstr = r.construction ?? ""; l.shellMat = r.shell_material ?? ""; l.coatThk = (/\d+(?:\.\d+)?/.exec(r.coating_thickness ?? "") ?? [""])[0];
      { const m = (r.roll_material ?? "").toLowerCase(); l.material = /cast|ci\b|iron/.test(m) ? "ci" : /steel/.test(m) ? "steel" : ""; }
      // what the enquiry already says about price and spec goes straight in; the spec lines can still be edited or taken out
      if (r.rate_sqcm) { l.rate = String(r.rate_sqcm); l.rateMode = "manual"; }
      if (r.price_each) l.price = String(r.price_each);
      // a price written inside the spec text ("New roll, price Rs. 41,50,000/-", from an enquiry read before prices had their own box) is the price, not a spec line
      const os0 = r.other_spec ?? ""; let osClean = os0;
      { const pm = /(?:^|[,;.\s])price\s*(?:is|of|:)?\s*(?:Rs\.?|₹|INR)?\s*([\d,]{4,})\s*(?:\/-?|-)?/i.exec(os0);
        if (pm && !r.price_each) { l.price = String(Number(pm[1].replace(/,/g, ""))); osClean = os0.replace(pm[0], " ").replace(/\s{2,}/g, " ").replace(/^[\s,;.\-]+|[\s,;.\-]+$/g, ""); } }
      const bv = (r.dyn_balancing ?? "").replace(/^\s*dynamic(ally)?\s+balanc\w*\s*[:\-]?\s*/i, "").trim();
      const rcLine = p.rollLines?.[r.id] != null ? p.costRateCard?.[p.rollLines[r.id] as number] : undefined;   // the line the costing picks for this roll
      const hardTxt = rcLine?.hardness ? rcLine.hardness : r.hardness;   // the costing picked a rate card line: its hardness is the one that prints, not a figure the enquiry read picked up
      const spec = [/\d/.test(bv) ? `Dynamic Balancing : ${bv}` : "", r.coating_thickness ? `Coating Thickness : ${/mm/i.test(r.coating_thickness) ? r.coating_thickness : r.coating_thickness + " mm"}` : "", hardTxt ? `Hardness : ${hardTxt}` : "", osClean].filter((x) => x.trim());
      l.extra = spec;
      if (rcLine && (l.kind === "new" || l.kind === "coat")) { l.roller = rcLine.roller; l.coating = rcLine.coating; l.picked = true; }
      { const cs = rollerCands(newRoll ? "coat" : l.kind, l.roller); if (cs.length === 1) l.roller = cs[0]; }   // one rate-card roller carries all the words: take it
      if (!l.roller.trim()) { const g = rollerGuess(l); if (g.length) { l.roller = g.find((x) => /\btop\b/i.test(x)) ?? g[0]; l.guessed = true; } }   // no roller named: the one this company asked for before (the Top roll when both fit)
      const want = r.our_coating || r.coating || "";
      const co = [...new Set(rowsFor(newRoll ? "coat" : l.kind, l.roller).map((x) => x.coating).filter((c) => c && c !== "NA"))];
      l.coating = co.find((c) => same(c, want)) ?? (co.length === 1 ? co[0] : (newRoll ? want : ""));
      if (l.picked && rcLine) l.coating = rcLine.coating;
      return l;
    })));
  });
  const [seq, setSeq] = useState(1000);
  useEffect(() => setSeq(lines.length + 1), []); // eslint-disable-line react-hooks/exhaustive-deps
  const setLine = (key: number, patch: Partial<DL>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const [pend, setPend] = useState<{ key: number; i: number } | null>(null);
  useEffect(() => { if (pend && p.costRateCard && p.costRateCard[pend.i]) { const L = p.costRateCard[pend.i]; setLines((ls) => ls.map((x) => (x.key === pend.key ? { ...x, roller: L.roller, coating: L.coating, guessed: false, picked: true } : x))); setPend(null); } }, [p.costRateCard, pend]);
  /** picks (or types) a roller and sets the coating when only one coating belongs to it */
  const pickRoller = (l: DL, roller: string) => {
    const row = rowsFor(l.kind === "new" ? "coat" : l.kind, roller);
    const co = [...new Set(row.map((x) => x.coating).filter((x) => x && x !== "NA"))];
    setLine(l.key, { guessed: false, roller, coating: co.length === 1 ? co[0] : co.some((x) => same(x, l.coating)) ? l.coating : l.kind === "new" && co.length === 0 ? l.coating : "" });
  };
  /** a text-only row (a heading such as "Option A", or "OR") put above the roll with that key, or at the end */
  const insertTextRow = (before: number | null) => {
    const k = seq; setSeq(k + 1);
    const row: DL = { ...blank(k, "custom"), desc: "", textOnly: true, qty: "0", costOpen: false };
    setLines((ls) => { if (before == null) return [...ls, row]; const at = ls.findIndex((x) => x.key === before); return at < 0 ? [...ls, row] : [...ls.slice(0, at), row, ...ls.slice(at)]; });
  };
  const wi = (l: DL, k: keyof DL, label: string, w = "w-20") => (
    <label className="inline-block text-[10px] text-stone-900">{label}
      <input value={String(l[k] ?? "")} onChange={(e) => setLine(l.key, { [k]: e.target.value } as Partial<DL>)} className={`${FIELD} mt-0.5 block ${w}`} /></label>);
  const rateIn = (l: DL, k: "pipeRate" | "castingRate" | "shaftRate", kind: string, label: string) => (
    <label className="inline-block text-[10px] text-stone-900">{label}
      <span className="mt-0.5 flex gap-1">
        <input value={l[k]} onChange={(e) => setLine(l.key, { [k]: e.target.value } as Partial<DL>)} className={`${FIELD} block w-20`} />
        <select value="" onChange={(e) => e.target.value && setLine(l.key, { [k]: e.target.value } as Partial<DL>)} className={`${FIELD} w-24 text-[11px]`}><option value="">pick…</option>{p.steel.filter((x) => x.kind === kind).map((x) => <option key={x.label} value={x.rs_per_kg}>{x.label} ₹{x.rs_per_kg}</option>)}</select>
      </span></label>);
  const addLine = (k: Kind) => { setLines((ls) => [...ls, blank(seq, k)]); setSeq((x) => x + 1); };
  /** a quick note under the rolls ("the above rate does not include housing or bearing"): a text row already filled in, every word still editable */
  const addNote = (text: string) => { const k = seq; setSeq(k + 1); setLines((ls) => [...ls, { ...blank(k, "custom"), desc: text, textOnly: true, qty: "0", costOpen: false }]); };
  /** a priced extra line, for example the housing or the bearing, to be given a price */
  const addExtra = (text: string) => { const k = seq; setSeq(k + 1); setLines((ls) => [...ls, { ...blank(k, "custom"), desc: text }]); };

  // ---- the currency: rupees, or US dollars with the rate that keeps our own totals in rupees
  const [currency, setCurrency] = useState(p.snapshot?.currency ?? "INR");
  const [fx, setFx] = useState(p.snapshot?.fx ?? p.lastFx ?? "");
  const isUsd = currency === "USD", fxn = num(fx);
  /** the dollar price each of a line: typed in dollars, else the rupee price converted */
  const usdOf = (l: DL, rupees: number) => (l.textOnly ? 0 : (l.usd ?? "").trim() ? num(l.usd ?? "") : fxn > 0 && rupees ? Math.round(rupees / fxn) : 0);

  // ---- the price of a line
  const calc = (l: DL) => {
    const q = Math.max(1, Math.round(num(l.qty)) || 1);
    const row = rateRow(l);
    if (l.textOnly) return { q: 0, unit: 0, rate: 0, row, cost: null as NewRollCost | null };
    // No price is worked out in the quotation. The price is the one given: typed here, or brought in from a costing. Only a rate typed by hand on a re-coating / grinding line still gives dia x length x rate.
    const rate = num(l.rate);
    let unit = 0; const cost = null as NewRollCost | null;
    if ((l.kind === "coat" || l.kind === "grind") && l.rateMode === "manual" && rate > 0) unit = Math.round(coatingAmount(num(l.dia), num(l.fl), rate));
    if (l.price.trim() !== "") unit = Math.round(num(l.price));
    return { q, unit, rate, row, cost };
  };
  /** Step 1 of the costing, after the roller and its sizes are in: hub or flange, with every reason for the suggestion ticked or crossed. */
  const hubFlangeChoice = (l: DL) => {
    const crit = materialCriteria({ thk: num(l.thk), roller: l.roller, drawConstr: l.drawConstr, shellMat: l.shellMat });
    const cur = /flange|bolt/i.test(l.constr) ? "ci" : /hub|shrink/i.test(l.constr) ? "steel" : "";
    return (
      <div className="mt-3 rounded-lg border border-stone-300 bg-stone-50 p-2.5">
        <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-stone-900">Steel or cast iron? (this decides the costing sheet: hub/gudgeons or flange)</div>
        <MaterialWhy list={crit.list} suggest={crit.suggest} why={crit.why} decided={crit.decided} chosen={cur}
          onPick={(m) => setLine(l.key, { constr: m === "steel" ? "Hub (gudgeon / plate), shrink-fitted" : "Flange, bolted", material: "", costOpen: true })} />
        {!cur && <div className="mt-1.5 text-[11.5px] text-stone-900">The app has selected one from the points above. Press the other section to choose it instead; the costing below follows.</div>}
      </div>
    );
  };
  /** "Press Top Roll - BDR" stays in the roller list, but prints as "Press Top Roll" */
  const noBdr = (t: string) => t.replace(/[ \t]*[-–—(][ \t]*BDR\b\)?/gi, "").replace(/\bBDR\b[ \t]*/gi, "").replace(/[ \t]{2,}/g, " ").replace(/[ \t]+$/gm, "").trim();   // the word BDR is never printed in a roller name on a quotation (coating types and any other text keep it)
  const printName = (n: string) => noBdr(n);
  const titleOf = (l: DL) => {
    const coat = l.coating ? (/(coating|covering)$/i.test(l.coating.trim()) ? l.coating : `${l.coating} Coating`) : "";
    const r = printName(l.roller) || "roll";
    if (l.kind === "custom") return l.desc.split("\n")[0] ?? "";
    if (l.kind === "new") return `New ${r}${coat ? ` With ${coat}` : ""}${l.titleTail ? ` ${l.titleTail}` : ""}`;
    if (l.kind === "coat") return `Re-Coating of ${r}${coat ? ` With ${coat}` : ""}`;
    if (l.kind === "grind") return `Grinding of ${r}`;
    return `Repair of ${r}`;
  };
  const specOf = (l: DL): string[] => {
    if (l.kind === "custom") return l.desc.split("\n").slice(1).filter(Boolean);
    const out: string[] = [];
    if (num(l.dia) && num(l.fl)) out.push(`Complete to Size : Dia ${l.dia} X ${l.fl} mm FL.`);
    if (l.kind === "new") {
      if (l.od) out.push(`Shell Dia / OD : ${l.od}mm`);
      if (l.thk) out.push(`Shell Thickness : ${l.thk}mm.`);
      if (l.bearingCentre) out.push(`Bearing Center. : ${l.bearingCentre}mm`);
      if (l.bearingNo) out.push(`Bearing No. : ${l.bearingNo}`);
    } else if (l.camber) out.push(`Cambering : ${l.camber}`);
    return [...out, ...l.extra.filter((x) => x.trim() && !(l.kind === "new" && l.thk && /^(pipe|shell)\s+(wall\s+)?thickness/i.test(x.trim())))]; // thickness is printed once, from its own box
  };

  // ---- the header of the document
  const [unitId, setUnitId] = useState<number | null>(p.snapshot?.unitId ?? p.unitId);
  const unit = p.units.find((u) => u.id === unitId);
  const place = /ghaziabad/i.test(unit?.name ?? "") ? "Ghaziabad" : /kheda|ahmedabad/i.test(unit?.name ?? "") ? "Ahmedabad" : "";
  const [billName, setBillName] = useState(p.snapshot?.billName ?? (p.billNames[0] ?? p.clientName));
  const [addrPlace, setAddrPlace] = useState(p.snapshot?.addrPlace ?? p.addressPlace);
  const [showAddr, setShowAddr] = useState(p.snapshot?.showAddr ?? true);
  const [prefix, setPrefix] = useState(p.prefix);
  const [seqNo, setSeqNo] = useState(String(p.nextNumber).padStart(3, "0"));
  const [seqTouched, setSeqTouched] = useState(!!p.fromTxn);   // the number of the job's own PI is kept, not replaced by the next free one
  const [auto, setAuto] = useState<{ n: number; last: string | null; lastWho: string | null } | null>(null);
  useEffect(() => {
    if (p.reviseOf || p.editId) return;
    const t = setTimeout(() => {
      fetch(`/api/quote-next?prefix=${encodeURIComponent(prefix.trim())}`).then((r) => r.json()).then((d) => { if (d?.n) { setAuto(d); if (!seqTouched) setSeqNo(String(d.n).padStart(3, "0")); } }).catch(() => undefined);
    }, 300);
    return () => clearTimeout(t);
  }, [prefix, seqTouched, p.reviseOf, p.editId]);
  const [date, setDate] = useState(p.snapshot?.date ?? new Date().toISOString().slice(0, 10));
  const [attn, setAttn] = useState(p.snapshot?.attn ?? p.attn); const [attnOn, setAttnOn] = useState(p.snapshot?.attnOn ?? true);
  const [salutation, setSalutation] = useState(p.snapshot?.salutation ?? (p.salutation || "Dear Sir,"));

  // ---- the terms
  const anyNew = lines.some((l) => l.kind === "new");
  const allRecoat = !anyNew;
  const deliveryOpts = allRecoat ? ["At earliest", "10-12 Weeks."] : ["10-12 Weeks.", "At earliest", "180 Days"];
  const rateOpts = [place ? `Ex- Our Works, ${place} and Taxes, Packing & Freight Extra.` : "Ex- Our Works, Taxes, Packing & Freight Extra.", "Ex- Our Works, Taxes, Packing & Freight Extra.", "Ex- Our Works and Freight Charge & Packing Charge Extra"].filter((x, i, a) => a.indexOf(x) === i);
  const payOpts = allRecoat ? ["100% against P.I.", "50% advance & balance against P.I.", "50% against P.O. & balance against P.I."] : ["50% advance & balance against P.I.", "100% against P.I.", "50% against P.O. & balance against P.I.", "40% advance & balance against P.I."];
  // what the client asked for in their message (read once, when the enquiry was made) starts the terms; the usual wording is used where they said nothing
  const th = p.termsHint ?? {};
  const pretty = (v: string | null | undefined) => { const t = (v ?? "").trim(); return t ? t.charAt(0).toUpperCase() + t.slice(1) : ""; };
  const [terms, setTerms] = useState<Record<string, { on: boolean; v: string }>>(p.snapshot?.terms ?? {
    Validity: { on: true, v: pretty(th.validity) || "15 Days." }, Delivery: { on: true, v: pretty(th.delivery) || (allRecoat ? "At earliest" : "10-12 Weeks.") }, Rate: { on: true, v: "" },
    Payment: { on: true, v: pretty(th.payment) || (allRecoat ? "100% against P.I." : "50% advance & balance against P.I.") }, GST: { on: true, v: "18% Extra" },
  });
  const [rateTouched, setRateTouched] = useState(!!p.snapshot?.terms);
  useEffect(() => { if (!rateTouched) setTerms((t) => ({ ...t, Rate: { ...t.Rate, v: rateOpts[0] } })); }, [place]); // eslint-disable-line react-hooks/exhaustive-deps
  const setTerm = (k: string, patch: Partial<{ on: boolean; v: string }>) => setTerms((t) => ({ ...t, [k]: { ...t[k], ...patch } }));
  const TERM_OPTS: Record<string, string[]> = { Validity: VALIDITY, Delivery: deliveryOpts, Rate: rateOpts, Payment: payOpts, GST: GST_OPTS };
  const [extraTerm, setExtraTerm] = useState(p.snapshot?.extraTerm ?? "");

  // ---- manufacturing block (new rolls only)
  // balancing without a figure ("included", "as required") is printed as a note under Manufacturing & Design Concept, like the sent quotations; with a figure (800 RPM) it is a line under the roll
  const plainBal = p.rolls.map((r) => (r.dyn_balancing ?? "").trim()).find((v) => v && !/\d/.test(v)) ?? "";
  const [balNote, setBalNote] = useState<{ on: boolean; v: string }>(p.snapshot?.balNote ?? { on: !!plainBal, v: /extra|not\s+incl|exclud/i.test(plainBal) ? "Dynamic Balancing will be charged extra." : "Above rate includes Dynamic Balancing." });
  const [mfg, setMfg] = useState<Record<string, { on: boolean; v: string }>>(() => {
    const fit = (m0: Record<string, { on: boolean; v: string }>, fresh: boolean) => {
      const m = m0.gud && OLD_GUDGEON[m0.gud.v] ? { ...m0, gud: { ...m0.gud, v: OLD_GUDGEON[m0.gud.v] } } : m0;
      const need = p.mfgNeed; if (!need) return m;
      const out = { ...m };
      for (const [k, std] of [["gud", MFG_GUDGEON], ["flg", MFG_FLANGE], ["jour", MFG_JOURNAL]] as const) {
        const cur = out[k] ?? { on: false, v: std[0] };
        if (!need[k] && std.includes(cur.v)) out[k] = { ...cur, on: false };            // not part of this roller
        else if (need[k] && (fresh || !out[k])) out[k] = { ...cur, on: true };
        // the wording follows the metal picked on the costing sheet (a line typed by hand is left alone)
        const word = k === "flg" ? need.flgText : k === "gud" ? need.gudText : null;
        if (need[k] && word && out[k] && std.includes(out[k].v)) out[k] = { ...out[k], v: word };
      }
      if (out.pipe && MFG_PIPE.includes(out.pipe.v) && (need.ciOnly || need.steelOnly)) out.pipe = { ...out.pipe, v: need.ciOnly ? MFG_PIPE[1] : MFG_PIPE[0] };
      return out;
    };
    if (p.snapshot?.mfg) return fit(p.snapshot.mfg, false);
    const f = p.stored?.length && !p.snapshot?.lines?.length ? structureStored(p.stored).mfg : {};
    const got = Object.keys(f).length > 0;
    const ci = (p.costings ?? []).some((c) => c.kind === "new_roll" && c.pipeCI);   // the costing says a Cast iron pipe: it takes bolted flanges
    const start = {
      pipe: { on: got ? !!f.pipe : true, v: f.pipe ?? (ci ? MFG_PIPE[1] : MFG_PIPE[0]) }, gud: { on: got ? !!f.gud : true, v: f.gud ?? MFG_GUDGEON[0] },
      flg: { on: got ? !!f.flg : ci, v: f.flg ?? MFG_FLANGE[0] },
      jour: { on: got ? !!f.jour : true, v: f.jour ?? MFG_JOURNAL[0] }, bal: { on: got ? !!f.bal : true, v: f.bal ?? MFG_BALANCE[0] },
    };
    return got ? start : fit(start, true);   // a stored quotation read from its PDF keeps exactly what it said
  });

  // ---- who signs
  const [sales, setSales] = useState(p.snapshot?.sales ?? p.salesDefault);
  const [salesPhone, setSalesPhone] = useState(p.snapshot?.salesPhone ?? p.people.find((x) => same(x.name, p.salesDefault))?.phone ?? "");
  const [moreSales, setMoreSales] = useState<{ name: string; phone: string }[]>(p.snapshot?.moreSales ?? []);   // further sales people printed under the first one, each with a mobile number
  const [notes, setNotes] = useState(p.snapshot?.notes ?? "");
  const [reason, setReason] = useState(p.revisionReason ?? "");
  // the document's own sentences and text typed in anywhere: all free to change
  const [introText, setIntroText] = useState(p.snapshot?.introText ?? DEFAULT_INTRO);
  const [closingText, setClosingText] = useState(p.snapshot?.closingText ?? DEFAULT_CLOSING);
  const [freeBlocks, setFreeBlocks] = useState<{ id: number; at: string; text: string }[]>(p.snapshot?.freeBlocks ?? []);

  // ---- quick entry
  const [quick, setQuick] = useState(""); const [quickBusy, setQuickBusy] = useState(false); const [quickMsg, setQuickMsg] = useState("");
  const fill = async () => {
    setQuickBusy(true); setQuickMsg("");
    try {
      const r = await fetch("/api/quote-fill", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: quick }) });
      const j = await r.json();
      if (!r.ok || j.error) { setQuickMsg(j.error ?? "Could not read that."); return; }
      const s = j.spec as { date?: string | null; attn?: string | null; unit?: string | null; gst?: number | null; validity?: string | null; delivery?: string | null; rate?: string | null; payment?: string | null; extra?: string | null; sales?: string | null; show_total?: boolean | null;
        lines: { work: string; roller: string | null; display: string | null; coating: string | null; dia: number | null; fl: number | null; qty: number; rate: number | "min" | "std" | null; price: number | null; description: string | null }[] };
      if (s.date) setDate(s.date);
      if (s.attn) { setAttn(s.attn); setAttnOn(true); }
      if (s.unit) { const u = p.units.find((x) => new RegExp(s.unit === "ghaziabad" ? "ghaziabad|up\\b" : "kheda|ahmedabad|gujarat", "i").test(x.name)); if (u) setUnitId(u.id); }
      const t: Record<string, string | null | undefined> = { Validity: s.validity, Delivery: s.delivery, Rate: s.rate, Payment: s.payment };
      for (const k of Object.keys(t)) if (t[k]) { setTerm(k, { on: true, v: String(t[k]) }); if (k === "Rate") setRateTouched(true); }
      if (s.gst) setTerm("GST", { on: true, v: `${s.gst}% Extra` });
      if (s.extra) setExtraTerm(s.extra);
      if (s.sales) { const who = p.people.find((x) => same(x.name, s.sales) || norm(x.name).includes(norm(s.sales)) || norm(s.sales).includes(norm(x.name))); setSales(who?.name ?? s.sales); setSalesPhone(who?.phone ?? ""); }
      if (s.lines?.length) {
        let k = seq;
        const made = s.lines.map((x): DL => {
          const kind: Kind = x.work === "Grinding" ? "grind" : x.work === "Repair" ? "repair" : x.work === "New roll" ? "new" : x.work === "Recoating" ? "coat" : "custom";
          const l = blank(k++, kind);
          l.roller = (x.display && kind !== "coat" && kind !== "grind" ? x.display : x.roller) ?? x.display ?? ""; l.coating = x.coating ?? ""; l.dia = x.dia ? String(x.dia) : ""; l.fl = x.fl ? String(x.fl) : ""; l.qty = String(x.qty || 1);
          if (typeof x.rate === "number") { l.rateMode = "manual"; l.rate = String(x.rate); } else if (x.rate === "min") l.rateMode = "min";
          if (x.price) l.price = String(x.price);
          if (kind === "custom") l.desc = x.description ?? l.roller;
          return l;
        });
        setLines(made); setSeq(k);
      }
      setQuickMsg("Filled from your message. Check it below, change anything, then Generate.");
    } catch { setQuickMsg("Could not reach the app. Try again."); } finally { setQuickBusy(false); }
  };

  // ---- change it by typing: the AI reads the quotation as it stands plus what you want different, and edits the form
  const [chg, setChg] = useState(""); const [chgBusy, setChgBusy] = useState(false); const [chgMsg, setChgMsg] = useState("");
  const [chatOpen, setChatOpen] = useState(false);
  const [chat, setChat] = useState<{ role: "user" | "assistant"; text: string }[]>([]);
  const chatEnd = useRef<HTMLDivElement>(null);
  useEffect(() => { chatEnd.current?.scrollIntoView({ block: "nearest" }); }, [chat, chgBusy]);
  const WORK: Record<Kind, string> = { new: "New roll", coat: "Recoating", grind: "Grinding", repair: "Repair", custom: "Other" };
  const kindOf = (w: string): Kind => (w === "Grinding" ? "grind" : w === "Repair" ? "repair" : w === "New roll" ? "new" : w === "Recoating" ? "coat" : "custom");
  const LINE_FIELDS = ["roller", "coating", "dia", "fl", "qty", "rate", "price", "usd", "desc", "camber", "od", "thk", "bearingNo", "bearingCentre", "titleTail",
    "pipeLen", "pipeRate", "castingKg", "castingRate", "shaftDia", "shaftLen", "shaftRate", "machining", "sub1", "sub2", "sub3", "sub4", "marginPct",
    "coatAllow", "shaftTol", "jLens", "material", "constr", "drawConstr", "shellMat", "coatThk"] as const;
  const amend = async () => {
    const said = chg.trim(); if (said.length < 2 || chgBusy) return;
    const before = chat;
    setChat((c) => [...c, { role: "user", text: said }]); setChg("");
    setChgBusy(true); setChgMsg("");
    try {
      const form = {
        header: { currency, exchangeRate: fx, client: billName, attn, attnOn, salutation, date, sales, salesPhone, notes, extraTerm },
        terms, manufacturing: mfg, balanceNote: balNote,
        introText, closingText, freeBlocks: freeBlocks.map((b) => ({ at: b.at, text: b.text })),
        lines: lines.map((l) => { const o: Record<string, unknown> = { kind: l.kind, rateMode: l.rateMode, extra: l.extra, textOnly: !!l.textOnly }; for (const f of LINE_FIELDS) o[f] = l[f] ?? ""; if (l.kind !== "custom") o.printed = l.descOv ?? [titleOf(l), ...specOf(l)].join("\n"); return o; }),
      };
      const r = await fetch("/api/quote-edit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ form, instruction: said, history: before.slice(-8) }) });
      const j = await r.json();
      if (!r.ok || j.error) { setChat((c) => [...c, { role: "assistant", text: j.error ?? "I could not read that. Please say it again." }]); return; }
      const f = j.form as typeof form;
      const S = (v: unknown) => (v === null || v === undefined ? "" : String(v));
      const h = f.header ?? ({} as typeof form.header);
      if (h.client !== undefined && S(h.client) !== billName) setBillName(S(h.client));
      if (h.currency !== undefined && (S(h.currency) === "USD" || S(h.currency) === "INR") && S(h.currency) !== currency) pickCurrency(S(h.currency));
      if (h.exchangeRate !== undefined && S(h.exchangeRate) !== fx) setFx(S(h.exchangeRate));
      if (h.attn !== undefined) setAttn(S(h.attn));
      if (h.attnOn !== undefined) setAttnOn(!!h.attnOn);
      if (h.salutation !== undefined && S(h.salutation)) setSalutation(S(h.salutation));
      if (h.date && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(S(h.date))) setDate(S(h.date));
      if (h.sales !== undefined && S(h.sales) !== sales) setSales(S(h.sales));
      if (h.salesPhone !== undefined) setSalesPhone(S(h.salesPhone));
      if (h.notes !== undefined) setNotes(S(h.notes));
      if (h.extraTerm !== undefined) setExtraTerm(S(h.extraTerm));
      if (f.terms) for (const k of Object.keys(terms)) { const t = f.terms[k]; if (t && (t.on !== terms[k].on || S(t.v) !== terms[k].v)) { setTerm(k, { on: !!t.on, v: S(t.v) }); if (k === "Rate") setRateTouched(true); } }
      if (f.manufacturing) setMfg((m) => { const out: Record<string, { on: boolean; v: string }> = {}; for (const k of new Set([...Object.keys(m), ...Object.keys(f.manufacturing)])) { const x = f.manufacturing[k]; out[k] = x ? { on: !!x.on, v: S(x.v) } : m[k]; } return out; });
      if (typeof f.introText === "string" && f.introText !== introText) setIntroText(f.introText);
      if (typeof f.closingText === "string" && f.closingText !== closingText) setClosingText(f.closingText);
      if (Array.isArray(f.freeBlocks)) setFreeBlocks(f.freeBlocks.filter((b) => b && typeof b.text === "string" && ["greeting", "table", "terms", "end"].includes(String(b.at))).map((b, bi) => ({ id: bi + 1, at: String(b.at), text: b.text })));
      if (f.balanceNote) setBalNote({ on: !!f.balanceNote.on, v: S(f.balanceNote.v) });
      if (Array.isArray(f.lines)) {
        let k = seq;
        const kinds: Kind[] = ["new", "coat", "grind", "repair", "custom"];
        const out: DL[] = f.lines.map((x, i) => {
          const kind = (kinds.includes(x.kind as Kind) ? x.kind : "custom") as Kind;
          const old = lines[i];
          const l: DL = old && old.kind === kind ? { ...old } : blank(k++, kind);
          const rec = x as Record<string, unknown>;
          for (const fld of LINE_FIELDS) if (rec[fld] !== undefined) (l as unknown as Record<string, unknown>)[fld] = S(rec[fld]);
          if (x.rateMode === "std" || x.rateMode === "min" || x.rateMode === "manual") l.rateMode = x.rateMode;
          if (Array.isArray(x.extra)) l.extra = (x.extra as unknown[]).map(S).filter((e) => e.trim());
          if (rec.textOnly !== undefined) { l.textOnly = !!rec.textOnly; if (l.textOnly) { l.qty = "0"; l.price = ""; } }
          if (typeof rec.printed === "string" && kind !== "custom") { const o0 = old && old.kind === kind ? old : null; const sent = o0 ? (o0.descOv ?? [titleOf(o0), ...specOf(o0)].join("\n")) : null; if (rec.printed !== sent) l.descOv = rec.printed; }
          return l;
        });
        setLines(out); setSeq(k + 1);
      }
      const q = Array.isArray(j.questions) ? (j.questions as string[]).filter(Boolean) : [];
      const reply = [j.reply ? String(j.reply) : j.summary ? String(j.summary) : "Done. Check the form below.", ...(j.reply ? [] : q)].filter(Boolean).join("\n");
      setChat((c) => [...c, { role: "assistant", text: reply }]);
    } catch { setChat((c) => [...c, { role: "assistant", text: "I could not reach the app just now. Please try again." }]); } finally { setChgBusy(false); }
  };

  // an export quotation carries no "GST 18% extra" line by default; it can be ticked back on in the terms
  function pickCurrency(c: string) { setCurrency(c); setTerm("GST", { ...terms.GST, on: c !== "USD" }); }

  // ---- what is still missing
  const need: string[] = [];
  if (!billName.trim()) need.push("Client");
  if (!seqNo.trim()) need.push("Quotation number");
  if (!lines.length) need.push("At least one roll");
  lines.forEach((l, i) => { if (l.textOnly) return; const c = calc(l); if (isUsd ? !(usdOf(l, c.unit) > 0) : !c.unit) need.push(`Roll ${i + 1}: ${l.kind === "custom" || l.kind === "repair" ? "price" : (num(l.dia) && num(l.fl)) || l.kind === "new" ? "price or rate" : "size and rate"}`); if (!l.roller.trim() && l.kind !== "custom") need.push(`Roll ${i + 1}: roller`); });
  if (terms.Payment.on && !terms.Payment.v.trim()) need.push("Payment terms");
  if (!sales.trim()) need.push("Sales person");
  if (isUsd && !(fxn > 0)) need.push("Exchange rate (1 USD = how many rupees)");

  // ---- what is sent to be saved
  const saved = lines.map((l) => {
    const c = calc(l);
    const description = l.kind === "custom" ? l.desc : (l.descOv != null ? l.descOv : [titleOf(l), ...specOf(l)].join("\n"));
    const dollars = isUsd ? usdOf(l, c.unit) : 0;
    const unit = isUsd ? Math.round(dollars * fxn * 100) / 100 : c.unit;   // what is stored is always rupees
    const base = { description, qty: c.q, unit_price: unit, fx_price: isUsd ? dollars : null, roll_id: l.roll_id, option: l.opt ?? "" };
    if (l.kind === "coat" || l.kind === "grind") return { ...base, costing: { mode: "coating", work: l.kind === "grind" ? "Grinding" : "Recoating", dia: num(l.dia), fl: num(l.fl), rate: c.rate, rateId: c.row ? String(c.row.id) : "", amount: unit } };
    if (l.kind === "new" && c.cost) return { ...base, costing: { mode: "newroll", ...c.cost, inputs: { key: l.key, mode: "newroll", roll_id: l.roll_id, description, qty: c.q, work: "Recoating", dia: l.dia, fl: l.fl, rate: String(c.rate), rateId: c.row ? String(c.row.id) : "", direct: "", pipeOd: l.od, pipeThk: l.thk, pipeLen: l.pipeLen, pipeRate: l.pipeRate, castingKg: l.castingKg, castingRate: l.castingRate, shaftDia: l.shaftDia, shaftLen: l.shaftLen, shaftRate: l.shaftRate, machining: l.machining, sub1: l.sub1, sub2: l.sub2, sub3: l.sub3, sub4: l.sub4, marginPct: l.marginPct } } };
    return { ...base, costing: { mode: l.kind === "repair" ? "repair" : "custom", direct: unit } };
  });
  const mfgLines = anyNew ? [mfg.pipe.on && mfg.pipe.v && `Manufactured with ${mfg.pipe.v}`, mfg.gud.on && mfg.gud.v && `Fitted with ${mfg.gud.v}`, mfg.flg?.on && mfg.flg.v && `Fitted with ${mfg.flg.v}`, mfg.jour.on && mfg.jour.v && `Fitted with ${mfg.jour.v}`, mfg.bal.on && mfg.bal.v, ...Object.entries(mfg).filter(([k, x]) => /^x\d+$/.test(k) && x.on && x.v.trim()).map(([, x]) => x.v.trim())].filter(Boolean) : (balNote.on && balNote.v.trim() ? [`Note: ${balNote.v.trim()}`] : []);
  const gstPct = terms.GST.on ? (parseFloat(terms.GST.v) || 18) : 18;
  const total = saved.reduce((a, l) => a + l.qty * l.unit_price, 0);
  const totalUsd = saved.reduce((a, l) => a + l.qty * (l.fx_price ?? 0), 0);
  /** a spot in the document where anything can be typed: it prints exactly as written, at that place */
  const freeSpot = (at: string) => (
    <div className="my-1.5">
      {freeBlocks.filter((b) => b.at === at).map((b) => (
        <div key={b.id} className="mt-1 flex items-start gap-2">
          <textarea value={b.text} rows={2} onChange={(e) => setFreeBlocks((fb) => fb.map((x) => (x.id === b.id ? { ...x, text: e.target.value } : x)))} placeholder="Type anything. It prints exactly as written, here." className={`${FIELD} w-full`} />
          <Cross onClick={() => setFreeBlocks((fb) => fb.filter((x) => x.id !== b.id))} />
        </div>
      ))}
      <button type="button" onClick={() => setFreeBlocks((fb) => [...fb, { id: Math.max(0, ...fb.map((x) => x.id)) + 1, at, text: "" }])} className="mt-1 text-[12px] text-sky-700 underline">+ Add text here</button>
    </div>
  );
  const t = (k: string) => (terms[k].on ? terms[k].v : "");

  const unitList = (units: Unit[]) => units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>);

  return (
    // a quotation is saved only by pressing "Save quotation": Enter inside a box never saves it by accident (that would use up a quotation number)
    <form action={saveQuote} onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") e.preventDefault(); }} className="mx-auto max-w-[920px] space-y-3">
      <input type="hidden" name="enquiry_id" value={p.enquiryId} />
      {p.reviseOf && <input type="hidden" name="revise_of" value={p.reviseOf} />}
      {p.editId && <input type="hidden" name="edit_id" value={p.editId} />}
      <input type="hidden" name="editor" value={JSON.stringify({ currency, fx, lines, terms, mfg, balNote, extraTerm, notes, sales, salesPhone, moreSales, billName, addrPlace, showAddr, attn, attnOn, salutation, unitId, date, introText, closingText, freeBlocks })} />
      <input type="hidden" name="lines" value={JSON.stringify(saved)} />
      <input type="hidden" name="prefix" value={prefix} />
      <input type="hidden" name="quote_seq" value={seqNo} />
      <input type="hidden" name="quote_date" value={date} />
      <input type="hidden" name="currency" value={currency} />
      <input type="hidden" name="fx_rate" value={isUsd && fxn > 0 ? fxn : ""} />
      <input type="hidden" name="unit_id" value={unitId ?? ""} />
      <input type="hidden" name="attn" value={attnOn ? attn : ""} />
      <input type="hidden" name="salutation" value={salutation} />
      <input type="hidden" name="intro_text" value={introText.trim() === DEFAULT_INTRO ? "" : introText} />
      <input type="hidden" name="closing_text" value={closingText.trim() === DEFAULT_CLOSING ? "" : closingText} />
      <input type="hidden" name="more_sales" value={JSON.stringify(moreSales.filter((m) => m.name.trim()))} />
      <input type="hidden" name="free_blocks" value={JSON.stringify(freeBlocks.filter((b) => b.text.trim()).map((b) => ({ at: b.at, text: b.text })))} />
      <input type="hidden" name="gst_pct" value={gstPct} />
      <input type="hidden" name="gst_terms" value={t("GST")} />
      <input type="hidden" name="validity" value={t("Validity")} />
      <input type="hidden" name="delivery" value={t("Delivery")} />
      <input type="hidden" name="rate_terms" value={t("Rate")} />
      <input type="hidden" name="payment_terms" value={t("Payment")} />
      <input type="hidden" name="extra_terms" value={extraTerm} />
      <input type="hidden" name="bill_to_name" value={billName} />
      <input type="hidden" name="bill_to_place" value={showAddr ? addrPlace : ""} />
      <input type="hidden" name="mfg" value={mfgLines.length ? JSON.stringify(mfgLines) : ""} />
      <input type="hidden" name="internal_notes" value={notes} />
      <input type="hidden" name="sales_name" value={sales} />
      <input type="hidden" name="sales_phone" value={salesPhone} />

      {p.savedBanner && <div className="rounded-md bg-emerald-50 px-3 py-1.5 text-[13px] font-semibold text-emerald-800">✓ Saved</div>}
      {p.askReason ? (
        <label className="block rounded-lg border-2 border-amber-400 bg-amber-50 px-3 py-2">
          <span className="text-[13.5px] font-bold text-amber-950">What are we changing in this revision?</span>
          <textarea name="revision_reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. bearing changed to 22315K, shell thickness 18 mm, rate revised" className="mt-1 w-full rounded-md border border-amber-300 bg-white px-2.5 py-2 text-[14px] text-stone-900 focus:border-red-500 focus:outline-none" />
        </label>
      ) : null}
      <div><button name="then" value="pdf" className="w-full rounded-md bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700">{p.editId ? "Save changes" : "Save quotation"}</button></div>

      <label className="block rounded-lg border-2 border-violet-300 bg-violet-50/60 px-3 py-2">
        <span className="text-[13px] font-bold text-violet-950">How this price was arrived at <span className="font-semibold text-violet-800">(internal note: never printed, never sent to the client, shown whenever you open the quotation)</span></span>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={4} placeholder="e.g. Mohit's price 11,000 + our addition 2,000 + SKF bearings 4,000 = 17,000" className="mt-1 w-full rounded border border-violet-300 bg-white px-2 py-1.5 text-[13px] text-stone-950" />
      </label>
      <div><button type="button" onClick={() => setChatOpen(true)} className="w-full rounded-md border-2 border-sky-500 bg-sky-50 px-4 py-2 text-sm font-semibold text-sky-900 hover:bg-sky-100">✦ Edit this quotation with AI{chat.length > 0 ? `  ·  ${chat.filter((m) => m.role === "user").length} message${chat.filter((m) => m.role === "user").length > 1 ? "s" : ""} so far` : ""}</button></div>
      {chatOpen && (
        <div className="fixed inset-y-0 right-0 z-50 flex w-full max-w-[430px] flex-col border-l border-stone-300 bg-white shadow-2xl">
          <div className="flex items-center border-b border-sky-200 bg-sky-50 px-3 py-2">
            <span className="text-sm font-bold text-sky-900">✦ Edit this quotation with AI</span>
            {chat.length > 0 ? <button type="button" onClick={() => setChat([])} className="ml-auto mr-2 text-[11.5px] text-sky-700 underline">Clear chat</button> : <span className="ml-auto" />}
            <button type="button" onClick={() => setChatOpen(false)} title="Close (the chat is kept)" className="rounded px-2 text-lg leading-none text-stone-600 hover:bg-stone-100">×</button>
          </div>
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-2">
            {chat.length === 0 ? <div className="text-[12.5px] text-stone-600">Ask me anything about this quotation, or tell me what to change. I change the form on the left and tell you what I did. Nothing is saved until you press Save.</div> : null}
            {chat.map((m, i) => (
              <div key={i} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
                <div className={`max-w-[88%] whitespace-pre-wrap rounded-2xl px-3 py-1.5 text-[13px] ${m.role === "user" ? "bg-sky-600 text-white" : "bg-stone-100 text-stone-900"}`}>{m.text}</div>
              </div>
            ))}
            {chgBusy ? <div className="flex justify-start"><div className="rounded-2xl bg-stone-100 px-3 py-1.5 text-[13px] text-stone-600">Thinking…</div></div> : null}
            <div ref={chatEnd} />
          </div>
          <div className="flex items-end gap-2 border-t border-sky-200 px-3 py-2">
            <textarea value={chg} rows={2} onChange={(e) => setChg(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void amend(); } }}
              placeholder="Message… (Enter sends, Shift + Enter for a new line)" className="flex-1 rounded-lg border border-sky-300 bg-white px-2.5 py-1.5 text-[13px]" />
            <button type="button" onClick={amend} disabled={chgBusy || chg.trim().length < 2} className="rounded-lg bg-sky-600 px-4 py-2 text-[13px] font-semibold text-white hover:bg-sky-700 disabled:opacity-50">Send</button>
          </div>
        </div>
      )}

      {/* the quotation itself */}
      <div className="rounded-lg border border-stone-300 bg-white p-6 text-[13px] shadow-sm">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.jpg" alt="" className="h-16 w-auto object-cover object-left" style={{ width: 70 }} />
            <div>
              <div className="font-serif text-[22px] font-bold text-[#b5121b]">Ashoka Rolls LLP</div>
              <div className="max-w-md text-[12px] text-stone-700">{unit?.address ?? ""}</div>
              <div className="text-[12px] text-stone-700">E-Mail- {unit?.email ?? "marketing@ashokarolls.com"}, Website – www. ashokarolls.com</div>
            </div>
          </div>
          <div className="text-right text-[12px]">
            <div>GST No. <b>{unit?.gst_no ?? ""}</b></div>
            <select value={unitId ?? ""} onChange={(e) => setUnitId(parseInt(e.target.value, 10) || null)} className={`mt-1 ${FIELD}`}>{unitList(p.units)}</select>
            {p.unitWhy && <div className="mt-0.5 max-w-[220px] text-[11px] text-stone-900">Suggested because {p.unitWhy}.</div>}
          </div>
        </div>

        <div className="my-4 text-center font-serif text-[15px] font-bold">Quotation</div>

        <div className="grid gap-3 border border-stone-400 p-3 md:grid-cols-[1fr_auto]">
          <div className="space-y-2">
            <div className="flex items-center gap-2"><span className="font-serif text-[15px] font-bold">M/s.</span>
              {/* the company name is free text: pick one of this company's names from the list, or type any other */}
              <input value={billName} list="bill-names" onChange={(e) => setBillName(e.target.value)} className={`${FIELD} flex-1`} />
              <datalist id="bill-names">{p.billNames.map((n) => <option key={n} value={n} />)}</datalist>
            </div>
            <div className="flex items-center gap-1">
              {showAddr ? (
                <>
                  {p.addresses.length > 0 && <select value={p.addresses.some((a) => a.place === addrPlace) ? addrPlace : OWN} onChange={(e) => setAddrPlace(e.target.value === OWN ? "" : e.target.value)} className={`${FIELD} flex-1`}>
                    {p.addresses.map((a) => <option key={a.label} value={a.place}>{a.label}{a.place ? "" : " (no town)"}</option>)}
                    <option value={OWN}>Other, type the town…</option>
                  </select>}
                  {(p.addresses.length === 0 || !p.addresses.some((a) => a.place === addrPlace)) && <input value={addrPlace} onChange={(e) => setAddrPlace(e.target.value)} placeholder="Town – (State)" className={`${FIELD} flex-1`} />}
                  <Cross onClick={() => setShowAddr(false)} />
                </>
              ) : <button type="button" onClick={() => setShowAddr(true)} className="text-[12px] text-sky-700 underline">+ address under the name</button>}
            </div>
          </div>
          <div className="space-y-2 text-[12.5px]">
            <div className="flex items-center gap-2"><span className="w-24 text-emerald-700">Quotation No.</span>
              <input value={prefix} onChange={(e) => setPrefix(e.target.value)} disabled={!!p.reviseOf || !!p.editId} className={`${FIELD} w-52 font-mono text-[12px]`} />
              <input value={seqNo} onChange={(e) => { setSeqNo(e.target.value.replace(/\D/g, "")); setSeqTouched(true); }} disabled={!!p.reviseOf || !!p.editId} className={`${FIELD} w-16 text-center font-semibold`} />
              <span className="font-semibold text-stone-700">-Q</span>
            </div>
            {p.fromTxn ? <div className="pl-[104px] text-[11px] text-emerald-800">This transaction already has this number (its PI): the quotation keeps it.</div> : null}
            {auto?.last && <div className="pl-[104px] text-[11px] text-stone-900">Last in this series: {auto.last.split("/").pop()}{auto.lastWho ? ` (${auto.lastWho})` : ""}</div>}
            <div className="flex items-center gap-2"><span className="w-24 text-emerald-700">Dated</span><input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={FIELD} /></div>
          </div>
        </div>
        <div className="mt-2 flex items-center border border-stone-400 px-3 py-1.5">
          {attnOn ? (<><span className="font-semibold">Kind Attn.:</span><input value={attn} list="attn-list" onChange={(e) => setAttn(e.target.value)} placeholder="Mr. …" autoComplete="off" className={`${FIELD} ml-2 w-80`} />
            {(p.attnOptions ?? []).length > 0 && <select value="" onChange={(e) => e.target.value && setAttn(e.target.value)} className={`${FIELD} ml-2 w-56`}><option value="">Suggestions…</option>{(p.attnOptions ?? []).map((o) => <option key={o.name} value={o.name}>{o.name}{o.note ? ` · ${o.note}` : ""}</option>)}</select>}
            <datalist id="attn-list">{(p.attnOptions ?? []).map((o) => <option key={o.name} value={o.name} />)}</datalist><Cross onClick={() => setAttnOn(false)} /></>)
            : <button type="button" onClick={() => setAttnOn(true)} className="text-[12px] text-sky-700 underline">+ Kind Attn.</button>}
        </div>
        <div className="mt-2 border border-stone-400 px-3 py-2">
          <select value={salutation} onChange={(e) => setSalutation(e.target.value)} className={FIELD}><option>Dear Sir,</option><option>Dear Madam,</option><option>Dear Sir / Madam,</option></select>
          <textarea value={introText} rows={2} onChange={(e) => setIntroText(e.target.value)} className={`${FIELD} mt-1 w-full`} title="The opening sentence: change it however you like" />
          {freeSpot("greeting")}
        </div>


        {/* the rolls */}
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded border border-amber-200 bg-amber-50 px-3 py-2 text-[12.5px]">
          <b>Add a line:</b>
          <button type="button" onClick={() => addLine("new")} className="rounded bg-white px-2.5 py-1 font-semibold ring-1 ring-amber-300 hover:bg-amber-100">New roll</button>
          <button type="button" onClick={() => addLine("coat")} className="rounded bg-white px-2.5 py-1 font-semibold ring-1 ring-amber-300 hover:bg-amber-100">Re-coating</button>
          <button type="button" onClick={() => insertTextRow(null)} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-[13px] font-semibold text-stone-800 hover:border-stone-600" title="A line of text in the table, for example OPTION A or OR">+ Add a text row</button>
          <button type="button" onClick={() => addLine("grind")} className="rounded bg-white px-2.5 py-1 font-semibold ring-1 ring-amber-300 hover:bg-amber-100">Grinding</button>
          <button type="button" onClick={() => addLine("repair")} className="rounded bg-white px-2.5 py-1 font-semibold ring-1 ring-amber-300 hover:bg-amber-100">Repair</button>
          <button type="button" onClick={() => addLine("custom")} className="rounded bg-white px-2.5 py-1 font-semibold ring-1 ring-amber-300 hover:bg-amber-100">Other (type it)</button>
        </div>
        {lines.some((l) => l.kind === "new") && (
          <div className="mt-1.5 flex flex-wrap items-center gap-2 rounded border border-stone-200 bg-stone-50 px-3 py-2 text-[12.5px]">
            <b>Add a note:</b>
            <button type="button" onClick={() => addNote("The above rate does not include housing or bearing.")} className="rounded bg-white px-2.5 py-1 font-semibold ring-1 ring-stone-300 hover:bg-stone-100">Rate does not include housing / bearing</button>
            <button type="button" onClick={() => addNote("The above rate includes housing and bearing.")} className="rounded bg-white px-2.5 py-1 font-semibold ring-1 ring-stone-300 hover:bg-stone-100">Rate includes housing / bearing</button>
            <button type="button" onClick={() => addNote("")} className="rounded bg-white px-2.5 py-1 font-semibold ring-1 ring-stone-300 hover:bg-stone-100">Blank note (type it)</button>
            <b className="ml-2">Add a priced line:</b>
            <button type="button" onClick={() => addExtra("Housing for the above roller")} className="rounded bg-white px-2.5 py-1 font-semibold ring-1 ring-stone-300 hover:bg-stone-100">Housing</button>
            <button type="button" onClick={() => addExtra("Bearing for the above roller")} className="rounded bg-white px-2.5 py-1 font-semibold ring-1 ring-stone-300 hover:bg-stone-100">Bearing</button>
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded border border-stone-300 bg-white px-3 py-2 text-[13px] text-stone-900">
          <b>Currency:</b>
          {([["INR", "₹ Rupees"], ["USD", "$ US Dollars (USD)"]] as const).map(([v, label]) => (
            <button key={v} type="button" onClick={() => currency !== v && pickCurrency(v)} className={`rounded-md border px-3 py-1 font-semibold ${currency === v ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white hover:border-stone-600"}`}>{label}</button>
          ))}
          {isUsd && <>
            <label className="ml-2 flex items-center gap-1 font-semibold">1 USD = ₹ <input value={fx} onChange={(e) => setFx(e.target.value)} placeholder="today's rate" inputMode="decimal" className={`${FIELD} w-28`} /></label>
            <div className="w-full text-[11.5px] text-stone-700">Type each price in USD, or leave a rupee price to be converted at this rate. The rate does not print. The GST line is off for an export quotation; tick it in the terms if it applies.</div>
          </>}
        </div>
        <table className="mt-2 w-full table-fixed border-collapse border border-stone-400">
          <colgroup><col style={{ width: 44 }} /><col /><col style={{ width: 84 }} /><col style={{ width: 190 }} /></colgroup>
          <thead><tr className="text-left font-semibold text-emerald-700"><th className="border border-stone-400 p-1.5">S. No.</th><th className="border border-stone-400 p-1.5">Particulars</th><th className="border border-stone-400 p-1.5 text-center">Qty</th><th className="border border-stone-400 p-1.5">{isUsd ? "Price in USD" : "Price in Rs."}</th></tr></thead>
          <tbody>
            {lines.map((l, i) => {
              const c = calc(l);
              if (l.textOnly) return (
                <tr key={l.key} className="align-top">
                  <td className="border border-stone-400 p-1.5 text-stone-500">—</td>
                  <td colSpan={3} className="border border-stone-400 p-2">
                    <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-stone-900">Text row (prints in the table, no number, quantity or price)
                      <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="ml-auto text-[11px] font-normal normal-case text-red-600 hover:underline">Remove this row</button></div>
                    <textarea value={l.desc} onChange={(e) => setLine(l.key, { desc: e.target.value })} rows={2} placeholder="e.g. OPTION A  ·  or: OR  ·  or: Alternative option" className={`${FIELD} w-full font-semibold`} />
                  </td>
                </tr>
              );
              const rollers = l.kind === "custom" ? [] : rollersFor(l.kind === "new" ? "coat" : l.kind);
              const coats = coatingsFor(l);
              const useRC = (l.kind === "new" || l.kind === "coat") && !!p.costRateCard?.length;
              const kindLabel = { new: "New roll", coat: "Re-coating", grind: "Grinding", repair: "Repair", custom: "Other" }[l.kind];
              return (
                <tr key={l.key} className="align-top">
                  <td className="border border-stone-400 p-1.5 font-semibold">{lines.slice(0, i).filter((x) => !x.textOnly).length + 1}.</td>
                  <td className="border border-stone-400 p-2">
                    <div className="mb-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wide text-stone-900">{kindLabel}
                      <button type="button" onClick={() => insertTextRow(l.key)} className="ml-auto text-[11px] font-normal normal-case text-sky-700 hover:underline" title="Puts a line of text, such as Option B, in the table just above this roll">+ Insert a text row above</button>
                      <button type="button" onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className="ml-3 text-[11px] font-normal normal-case text-red-600 hover:underline">Remove this roll</button></div>
                    {l.kind === "custom" ? (
                      <textarea value={l.desc} onChange={(e) => setLine(l.key, { desc: e.target.value })} rows={3} placeholder="First line prints bold as the title; next lines as specs" className={`${FIELD} w-full`} />
                    ) : (
                      <div className="grid gap-2 md:grid-cols-2">
                        {useRC ? (
                          <>
                            <label className="block text-[11px] text-stone-900">Roller
                              <div className="cd qd"><Combo lines={p.costRateCard!} line={rcRoller(l) >= 0 ? rcRoller(l) : null} field="roller" onPick={(i) => { const L = p.costRateCard![i]; setLine(l.key, { roller: L.roller, coating: L.coating, guessed: false, picked: true, ...thkFromCard({ ...l, roller: L.roller, coating: L.coating }, L) }); }} /></div></label>
                            <label className="block text-[11px] text-stone-900">Coating
                              <div className="cd qd"><Combo lines={p.costRateCard!} line={rcExact(l) >= 0 ? rcExact(l) : null} field="coating" onPick={(i) => { const L = p.costRateCard![i]; setLine(l.key, { roller: L.roller, coating: L.coating, guessed: false, picked: true, ...thkFromCard({ ...l, roller: L.roller, coating: L.coating }, L) }); }} /></div></label>
                            {rcRoller(l) < 0 && l.roller.trim() ? <div className="text-[11.5px] text-stone-800 md:col-span-2"><span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-950">"{l.roller}" is not on the rate card: pick the roller from the list above.</span></div> : null}
                            {(() => { const gs = rollerGuess(l); return gs.length ? (<div className="text-[11.5px] text-stone-800 md:col-span-2">No roller named in the enquiry. This company's earlier enquiries had:{gs.map((r) => { const i = (p.costRateCard ?? []).findIndex((x) => same(x.roller, r)); return i < 0 ? null : <button key={r} type="button" onClick={() => { const L = p.costRateCard![i]; setLine(l.key, { roller: L.roller, coating: L.coating, guessed: true }); }} className="ml-1.5 rounded border border-amber-500 bg-amber-50 px-2 py-0.5 font-semibold text-amber-950 hover:bg-amber-100">{r}</button>; })} <span className="text-stone-600">(a suggestion: check it)</span></div>) : null; })()}
                            <div className="md:col-span-2"><NewRollerForm lines={p.costRateCard!} canEdit onAdded={(i) => setPend({ key: l.key, i })} /></div>
                          </>
                        ) : (
                          <><label className="relative block text-[11px] text-stone-900">Roller
                          <input value={l.roller} list={`r-${l.key}`} onChange={(e) => pickRoller(l, e.target.value)} placeholder="Choose or type" className={`${FIELD} mt-0.5 w-full pr-7`} autoComplete="off" />
                          {l.roller ? <button type="button" onClick={() => setLine(l.key, { roller: "" })} title="Remove this" className="absolute right-2 top-[1.55rem] text-[13px] leading-none text-stone-800 hover:text-red-600">✕</button> : null}
                          <datalist id={`r-${l.key}`}>{rollers.map((r) => <option key={r} value={r} />)}</datalist></label>
                        {(() => { const cs = rollerCands(l.kind === "new" ? "coat" : l.kind, l.roller); return cs.length > 1 ? (
                          <div className="text-[11.5px] text-stone-800 md:col-span-2">Not an exact rate-card name. Did you mean:{cs.map((r) => <button key={r} type="button" onClick={() => pickRoller(l, r)} className="ml-1.5 rounded border border-sky-400 bg-sky-50 px-2 py-0.5 font-semibold text-sky-900 hover:bg-sky-100">{r}</button>)}</div>) : null; })()}
                        {(() => { const gs = rollerGuess(l); return gs.length ? (
                          <div className="text-[11.5px] text-stone-800 md:col-span-2">No roller name in the enquiry. This company's earlier enquiries had:{gs.map((r) => <button key={r} type="button" onClick={() => pickRoller(l, r)} className="ml-1.5 rounded border border-amber-500 bg-amber-50 px-2 py-0.5 font-semibold text-amber-950 hover:bg-amber-100">{r}</button>)} <span className="text-stone-600">(a suggestion: check it)</span></div>) : null; })()}
                        {l.guessed && l.roller ? (() => { const alt = rollerGuess({ ...l, roller: "" }).filter((x) => x !== l.roller); return (
                          <div className="text-[11.5px] text-stone-800 md:col-span-2"><span className="rounded bg-amber-100 px-1.5 py-0.5 font-semibold text-amber-950">Picked from this company's earlier enquiry: please check it.</span>{alt.length ? <> Or:</> : null}{alt.map((r) => <button key={r} type="button" onClick={() => pickRoller(l, r)} className="ml-1.5 rounded border border-amber-500 bg-amber-50 px-2 py-0.5 font-semibold text-amber-950 hover:bg-amber-100">{r}</button>)}</div>); })() : null}
                        {l.kind !== "grind" && l.kind !== "repair" && (
                          <label className="relative block text-[11px] text-stone-900">Coating
                            <input value={l.coating} list={`c-${l.key}`} onChange={(e) => setLine(l.key, { coating: e.target.value })} placeholder={coats.length > 1 ? coats.join(" / ") : "Choose or type"} className={`${FIELD} mt-0.5 w-full pr-7`} autoComplete="off" />
                            {l.coating ? <button type="button" onClick={() => setLine(l.key, { coating: "" })} title="Remove this" className="absolute right-2 top-[1.55rem] text-[13px] leading-none text-stone-800 hover:text-red-600">✕</button> : null}
                            <datalist id={`c-${l.key}`}>{coats.map((x) => <option key={x} value={x} />)}</datalist></label>
                        )}</>
                        )}
                        {l.kind !== "repair" && <label className="relative block text-[11px] text-stone-900">Diameter (mm)<input value={l.dia} onChange={(e) => setLine(l.key, { dia: e.target.value })} className={`${FIELD} mt-0.5 w-full pr-7`} />{l.dia ? <button type="button" onClick={() => setLine(l.key, { dia: "" })} title="Remove this" className="absolute right-2 top-[1.55rem] text-[13px] leading-none text-stone-800 hover:text-red-600">✕</button> : null}</label>}
                        {l.kind !== "repair" && <label className="relative block text-[11px] text-stone-900">Face length (mm)<input value={l.fl} onChange={(e) => setLine(l.key, { fl: e.target.value })} className={`${FIELD} mt-0.5 w-full pr-7`} />{l.fl ? <button type="button" onClick={() => setLine(l.key, { fl: "" })} title="Remove this" className="absolute right-2 top-[1.55rem] text-[13px] leading-none text-stone-800 hover:text-red-600">✕</button> : null}</label>}
                        {l.kind === "new" && <>
                          <label className="relative block text-[11px] text-stone-900">Shell (= pipe) outer dia, OD (mm)<input value={l.od} onChange={(e) => setLine(l.key, { od: e.target.value })} className={`${FIELD} mt-0.5 w-full pr-7`} />{l.od ? <button type="button" onClick={() => setLine(l.key, { od: "" })} title="Remove this" className="absolute right-2 top-[1.55rem] text-[13px] leading-none text-stone-800 hover:text-red-600">✕</button> : null}</label>
                          <label className="relative block text-[11px] text-stone-900">Shell (= pipe) wall thickness (mm)<input value={l.thk} onChange={(e) => setLine(l.key, { thk: e.target.value })} className={`${FIELD} mt-0.5 w-full pr-7`} />{l.thk ? <button type="button" onClick={() => setLine(l.key, { thk: "" })} title="Remove this" className="absolute right-2 top-[1.55rem] text-[13px] leading-none text-stone-800 hover:text-red-600">✕</button> : null}</label>
                          <label className="relative block text-[11px] text-stone-900">Bearing no.<input value={l.bearingNo} onChange={(e) => setLine(l.key, { bearingNo: e.target.value })} className={`${FIELD} mt-0.5 w-full pr-7`} />{l.bearingNo ? <button type="button" onClick={() => setLine(l.key, { bearingNo: "" })} title="Remove this" className="absolute right-2 top-[1.55rem] text-[13px] leading-none text-stone-800 hover:text-red-600">✕</button> : null}</label>
                          <label className="relative block text-[11px] text-stone-900">Bearing centre (mm)<input value={l.bearingCentre} onChange={(e) => setLine(l.key, { bearingCentre: e.target.value })} className={`${FIELD} mt-0.5 w-full pr-7`} />{l.bearingCentre ? <button type="button" onClick={() => setLine(l.key, { bearingCentre: "" })} title="Remove this" className="absolute right-2 top-[1.55rem] text-[13px] leading-none text-stone-800 hover:text-red-600">✕</button> : null}</label>
                        </>}
                        {(l.kind === "coat" || l.kind === "grind") && <label className="block text-[11px] text-stone-900">Cambering
                          <select value={l.camber} onChange={(e) => setLine(l.key, { camber: e.target.value })} className={`${FIELD} mt-0.5 w-full`}><option value="">— not mentioned —</option><option>Yes</option><option>No</option></select></label>}
                      </div>
                    )}
                    {l.kind !== "custom" && l.extra.map((x, xi) => (
                      <div key={xi} className="mt-1.5 flex items-center"><input value={x} onChange={(e) => setLine(l.key, { extra: l.extra.map((y, yi) => (yi === xi ? e.target.value : y)) })} placeholder="e.g. Dynamic Balancing : 200 RPM" className={`${FIELD} flex-1`} /><Cross onClick={() => setLine(l.key, { extra: l.extra.filter((_, yi) => yi !== xi) })} /></div>
                    ))}
                    {l.kind !== "custom" && <button type="button" onClick={() => setLine(l.key, { extra: [...l.extra, ""] })} className="mt-1.5 text-[12px] text-sky-700 underline">+ Add another spec line</button>}
                    {l.kind === "custom" ? (
                      <div className="mt-2 rounded bg-stone-50 px-2 py-1.5 text-[12.5px] font-bold text-stone-900">
                        <div>{titleOf(l) || <span className="font-normal text-stone-800">The title prints here</span>}</div>
                        {specOf(l).map((s, si) => <div key={si}>{s}</div>)}
                      </div>
                    ) : (() => {
                      const auto = [titleOf(l), ...specOf(l)].join("\n");
                      const shown = l.descOv ?? auto;
                      return (
                        <div className="mt-2 rounded bg-stone-50 px-2 py-1.5">
                          <div className="mb-1 flex items-center justify-between text-[11px] text-stone-700">
                            <span>What prints on the quotation: you can change any word of it</span>
                            {l.descOv != null ? <button type="button" onClick={() => setLine(l.key, { descOv: undefined })} className="font-semibold text-sky-700 underline">Typed by hand · reset to automatic</button> : <span>automatic</span>}
                          </div>
                          <textarea value={shown} rows={Math.min(14, Math.max(4, shown.split("\n").length + 1))} onChange={(e) => setLine(l.key, { descOv: e.target.value })} className={`${FIELD} w-full text-[12.5px] font-bold`} />
                        </div>
                      );
                    })()}
                  </td>
                  <td className="border border-stone-400 p-1.5"><input value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} className={`${FIELD} w-full text-center`} /></td>
                  <td className="border border-stone-400 p-1.5">
                    {isUsd ? (<>
                      <div className="text-[11px] text-stone-900">Price each (USD)</div>
                      <input value={l.usd ?? ""} onChange={(e) => setLine(l.key, { usd: e.target.value })} placeholder={usdOf(l, c.unit) ? String(usdOf(l, c.unit)) : "type in USD"} className={`${FIELD} w-full font-semibold`} />
                      <div className="mt-1 text-right text-[13px] font-bold">{usdOf(l, c.unit) ? `${usdFmt(usdOf(l, c.unit))} Each` : ""}</div>
                      <div className="text-right text-[11px] text-stone-600">{(l.usd ?? "").trim() ? (fxn > 0 ? `= ₹${inr(num(l.usd ?? "") * fxn)}` : "") : c.unit ? (fxn > 0 ? `converted from ₹${inr(c.unit)}` : `₹${inr(c.unit)}: type the rate to convert`) : ""}</div>
                    </>) : (<>
                    <div className="text-[11px] text-stone-900">Price each (₹){l.price.trim() !== "" && (p.costings ?? []).length > 0 ? <span className="ml-1 text-emerald-800">· from the costing</span> : null}</div>
                    <input value={l.price} onChange={(e) => setLine(l.key, { price: e.target.value })} placeholder={c.unit ? inr(c.unit) : "type it"} className={`${FIELD} w-full font-semibold`} />
                    <div className="mt-1 text-right text-[13px] font-bold">{c.unit ? `${inr(c.unit)}/- Each` : ""}</div>
                    </>)}

                  </td>
                </tr>
              );
            })}
            {!lines.length && <tr><td colSpan={4} className="border border-stone-400 p-4 text-center text-stone-800">No rolls yet. Use the buttons above, or Quick entry.</td></tr>}
          </tbody>
        </table>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {lines.length > 0 && <button type="button" onClick={() => { const last = lines[lines.length - 1]; setLines((ls) => [...ls, { ...last, key: seq, extra: [...last.extra] }]); setSeq((x) => x + 1); }} className="rounded-md border border-red-300 bg-red-50 px-3 py-1.5 text-[13px] font-semibold text-red-700 hover:border-red-600">+ Add another roll like this one</button>}
          <button type="button" onClick={() => addLine("new")} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-[13px] font-semibold text-stone-800 hover:border-stone-600">+ Add a blank new roll</button>
          <button type="button" onClick={() => addLine("coat")} className="rounded-md border border-stone-300 bg-white px-3 py-1.5 text-[13px] font-semibold text-stone-800 hover:border-stone-600">+ Re-coating</button>
        </div>
        <div className="mt-1 text-right text-[12px] text-stone-900"><>The quotation prints a price against each line and no total. Sum of lines for your reference: {isUsd ? <>{usdFmt(totalUsd)} (₹{inr(total)}).</> : <>₹{inr(total)} + GST.</>}</></div>
        {freeSpot("table")}

        {!anyNew && !balNote.on && <div className="mt-2 text-[12px]"><button type="button" onClick={() => setBalNote({ ...balNote, on: true })} className="text-sky-700 underline">+ Add the note: Above rate includes Dynamic Balancing</button></div>}
        {/* terms */}
        <div className={`mt-3 grid gap-4 border border-stone-400 p-3 ${anyNew || balNote.on ? "md:grid-cols-2" : ""}`}>
          {!anyNew && balNote.on && (
            <div>
              <div className="font-semibold text-emerald-700 underline">Manufacturing &amp; Design Concept:</div>
              <div className="mt-1.5 flex items-start gap-2"><span className="w-12 shrink-0 pt-1 text-stone-950">Note :</span><input value={balNote.v} onChange={(e) => setBalNote({ ...balNote, v: e.target.value })} className={`${FIELD} w-full`} /><Cross onClick={() => setBalNote({ ...balNote, on: false })} /></div>
            </div>
          )}
          {anyNew && (
            <div>
              <div className="font-semibold text-emerald-700 underline">Manufacturing &amp; Design Concept:</div>
              {([["pipe", "Manufactured with", MFG_PIPE], ["gud", "Fitted with (hub/gudgeons)", MFG_GUDGEON], ["flg", "Fitted with (flange)", MFG_FLANGE], ["jour", "Fitted with (journal / shaft)", MFG_JOURNAL], ["bal", "Balance", MFG_BALANCE]] as const).map(([k, label, opts]) => {
                const cur = mfg[k] ?? { on: false, v: opts[0] };   // a quotation saved before a point existed has none of it yet
                const asked = p.mfgNeed ? (k === "gud" || k === "flg" || k === "jour" ? p.mfgNeed[k] : k === "pipe" ? true : undefined) : undefined;
                const why = asked === false ? (k === "flg" ? "Steel pipe: takes hub/gudgeons, no flange" : k === "gud" ? "Cast iron pipe: takes bolted flanges, no hub/gudgeons" : "Cast iron pipe with flanges: no separate shaft") : "";
                return (
                  <div key={k} className={`mt-1.5 flex items-start gap-2 rounded-md px-1.5 py-0.5 ${cur.on && asked ? "bg-emerald-50 ring-1 ring-emerald-300" : ""} ${asked === false && !cur.on ? "opacity-45" : ""} ${asked === false && cur.on ? "bg-amber-50 ring-1 ring-amber-400" : ""}`}>
                    <span className="w-44 shrink-0 pt-1 text-stone-950">{label} :{why ? <span className="block text-[11px] font-semibold text-stone-700">{cur.on ? "Check: " : "Not needed. "}{why}</span> : null}</span>
                    {cur.on ? <><Pick value={cur.v} options={[...opts]} onChange={(v) => setMfg((m) => ({ ...m, [k]: { ...(m[k] ?? cur), on: true, v } }))} /><Cross onClick={() => setMfg((m) => ({ ...m, [k]: { ...(m[k] ?? cur), on: false } }))} /></>
                      : <button type="button" onClick={() => setMfg((m) => ({ ...m, [k]: { ...(m[k] ?? cur), on: true } }))} className="pt-1 text-[12px] text-sky-700 underline">{asked === false ? "+ use anyway" : "+ put back"}</button>}
                  </div>
                );
              })}
              {Object.keys(mfg).filter((k) => /^x\d+$/.test(k)).map((k) => (
                <div key={k} className="mt-1.5 flex items-start gap-2">
                  <span className="w-44 shrink-0 pt-1 text-stone-950">Added line :</span>
                  <input value={mfg[k].v} onChange={(e) => setMfg((m) => ({ ...m, [k]: { on: true, v: e.target.value } }))} placeholder="Type the line exactly as it should print" className={`${FIELD} w-full max-w-xl`} />
                  <Cross onClick={() => setMfg((m) => { const n = { ...m }; delete n[k]; return n; })} />
                </div>
              ))}
              <button type="button" onClick={() => setMfg((m) => { let n = 1; while (m["x" + n]) n++; return { ...m, ["x" + n]: { on: true, v: "" } }; })} className="mt-1.5 text-[12px] text-sky-700 underline">+ Add a line</button>
            </div>
          )}
          <div>
            <div className="font-semibold text-emerald-700 underline">Term &amp; Conditions:</div>
            {Object.keys(terms).map((k) => (
              <div key={k} className="mt-1.5 flex items-start gap-2">
                <span className="w-16 shrink-0 pt-1 text-stone-950">{k} :</span>
                {terms[k].on ? <><Pick value={terms[k].v} options={TERM_OPTS[k]} onChange={(v) => { setTerm(k, { v }); if (k === "Rate") setRateTouched(true); }} /><Cross onClick={() => setTerm(k, { on: false })} /></>
                  : <button type="button" onClick={() => setTerm(k, { on: true })} className="pt-1 text-[12px] text-sky-700 underline">+ put back</button>}
              </div>
            ))}
            <div className="mt-1.5 flex items-start gap-2"><span className="w-16 shrink-0 pt-1 text-stone-950">Note :</span><input value={extraTerm} onChange={(e) => setExtraTerm(e.target.value)} placeholder="Anything else to print, e.g. All pipe & journals will be UT tested." className={`${FIELD} flex-1`} /></div>
          </div>
        </div>
        <div className="border-x border-b border-stone-400 px-3 py-1.5">{freeSpot("terms")}</div>
        <div className="border-x border-b border-stone-400 px-3 py-1.5"><textarea value={closingText} rows={1} onChange={(e) => setClosingText(e.target.value)} className={`${FIELD} w-full text-emerald-700`} title="The closing sentence: change it however you like" />{freeSpot("end")}</div>

        {/* sign-off */}
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div><div>Thanks &amp; Regards</div><div className="mt-6">For, <b>Ashoka Rolls LLP.</b></div>
            <div className="mt-6 font-bold">Mohit Gupta.<div className="font-normal">Managing Director</div></div></div>
          <div className="space-y-1.5">
            <div className="text-[11px] text-stone-900">Sales person</div>
            <Pick value={sales} options={p.people.map((x) => x.name)} onChange={(v) => { setSales(v); const w = p.people.find((x) => x.name === v); if (w?.phone) setSalesPhone(w.phone); }} />
            <div className="text-[11px] text-stone-900">Mobile no. under the name</div>
            <input value={salesPhone} onChange={(e) => setSalesPhone(e.target.value)} placeholder="+91-8851561043" className={`${FIELD} w-full`} />
            {moreSales.map((m, k) => (
              <div key={k} className="space-y-1.5 border-t border-dashed border-stone-300 pt-1.5">
                <div className="flex items-center justify-between text-[11px] text-stone-900"><span>Another sales person</span><button type="button" className="text-red-700 underline" onClick={() => setMoreSales((a) => a.filter((_, j) => j !== k))}>Remove</button></div>
                <Pick value={m.name} options={p.people.map((x) => x.name)} onChange={(v) => { const w = p.people.find((x) => x.name === v); setMoreSales((a) => a.map((y, j) => (j === k ? { name: v, phone: w?.phone ?? y.phone } : y))); }} />
                <input value={m.phone} onChange={(e) => setMoreSales((a) => a.map((y, j) => (j === k ? { ...y, phone: e.target.value } : y)))} placeholder="Mobile no. under this name" className={`${FIELD} w-full`} />
              </div>
            ))}
            <button type="button" className="text-[12px] font-semibold text-sky-800 underline" onClick={() => setMoreSales((a) => [...a, { name: "", phone: "" }])}>+ Add another sales person</button>
          </div>
        </div>
        <div className="mt-6 text-center text-[11px]">
          <div className="font-bold text-[#b5121b]">Ghaziabad /Ahmedabad</div>
          <div className="text-emerald-700">MANUFACTURERS OF ALL KINDS OF INDUSTRIAL AND PRINTING ROLLERS.</div>
          <div className="text-[10px] text-stone-800">Works (Unit-1) :- Block no. 304, Village-Chandana, Kheda- Dhola Road, Distt. - Kheda 387560 (Gujarat)</div>
          <div className="text-[10px] text-stone-800">Head Office &amp; Works (Unit-2) :- Plot No. 11, Site-2, Loni Road Industrial Area, Mohan Nagar, Ghaziabad-201007 (UP)</div>
        </div>
      </div>

      <div className="pb-6"><button name="then" value="pdf" className="w-full rounded-md bg-red-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-red-700">{p.editId ? "Save changes" : "Save quotation"}</button></div>
    </form>
  );
}
