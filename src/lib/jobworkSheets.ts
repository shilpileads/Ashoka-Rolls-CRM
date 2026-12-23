// The daily jobwork Excel sheets (Ghaziabad "DATA" tab, Ahmedabad "working" + "Party Code" tabs) are read and the Jobwork pages are brought in line with them.
// Rollers are matched to what is already in the app (party + challan + job no + roll) and UPDATED IN PLACE, so a note or a "ready" tick someone put on a roller survives
// the next upload; only what really changed in the sheet is written. A check (preview) shows what will change before anything is written.
import ExcelJS from "exceljs";
import fs from "node:fs";
import path from "node:path";
import { getDb, query } from "./db";
import { clearCache } from "./cache";
import { normName } from "./ingest/billing";
import { score } from "./tally";

export type Unit = "Ghaziabad" | "Ahmedabad";
/** the tag the rows of each sheet carry in the database (the same as the first one-off loads used, so the rows already there are the ones that get updated) */
export const SOURCE: Record<Unit, string> = { Ghaziabad: "excel", Ahmedabad: "excel-kheda" };
const NOT_REC = "(challan out not recorded)";
const ALIASES: [string, string][] = [["aanadeshwar", "^anandeshwar"], ["shuklambara", "^shuklambara"], ["k.r. pulp", "^k r pulp"], ["kailashidevi", "^kailashidevi"], ["solitare", "^solitaire"], ["kalra pak", "^kalra packing"], ["mahalaxmi craft", "^mahalaxmi.*craft"], ["dart paper", "^dart papers"]];

type Q = <T = any>(sql: string, p?: unknown[]) => Promise<T[]>; // eslint-disable-line @typescript-eslint/no-explicit-any
const plainQ: Q = (sql, p = []) => query(sql, p) as never;

/* ---------- reading the workbook ---------- */
const val = (c: ExcelJS.Cell): unknown => { const v: any = c.value; if (v && typeof v === "object" && !(v instanceof Date)) { if (v.richText) return v.richText.map((x: any) => x.text).join(""); if ("result" in v) return v.result; return null; } return v; }; // eslint-disable-line @typescript-eslint/no-explicit-any
const txt = (c: ExcelJS.Cell) => { const v = val(c); if (v == null) return ""; if (v instanceof Date) return v.toISOString().slice(0, 10); return String(v).trim(); };
const num = (c: ExcelJS.Cell) => { const v = val(c); const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/[^0-9.\-]/g, "")); return Number.isFinite(n) ? n : null; };
const dateOf = (c: ExcelJS.Cell): string | null => {
  const v = val(c); if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  const m = /(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(String(v ?? "")); if (!m) return null;
  let y = +m[3]; if (y < 1000) y += 2000; // "25" and a typed "025" are both 2025
  const mo = +m[2], d = +m[1]; if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};
/** "BDR Press Roll - Grinding & Journal Fitting - 950 X 4100-23-11-21" -> roll, work, dia, length. */
function readRoll(t: string) {
  let s = t.replace(/\s*-?\s*\d{1,2}-\d{1,2}-\d{2,4}\s*$/, "").trim();
  let dia: number | null = null, fl: number | null = null;
  const m = /(\d+(?:\.\d+)?)\s*[xX]\s*(\d+(?:\.\d+)?)/.exec(s); if (m) { dia = +m[1]; fl = +m[2]; s = (s.slice(0, m.index) + " - " + s.slice(m.index + m[0].length)).replace(/\s*-\s*-\s*/g, " - "); }
  const parts = s.split(/\s+-\s*|\s*-\s+/).map((x) => x.trim()).filter(Boolean);
  return { roll: parts[0] ?? t, work: parts.slice(1).join(" · ") || null, dia, fl };
}
function lev(a: string, b: string): number { if (a === b) return 0; const m = a.length, n = b.length; if (!m) return n; if (!n) return m; let prev = Array.from({ length: n + 1 }, (_, j) => j); for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; } return prev[n]; }

export interface SRow {
  pkey: string; party: string; code: string; job: string; chNo: string; recvd: string | null; chDate: string | null; inDate: string | null;
  roll: string; work: string | null; ini: number | null; fin: number | null; fl: number | null; qin: number;
  camb: string; hrd: string; thk: string; rub: string; jr: string; remark: string | null;
  qout: number; outNo: string; outDate: string | null; bill: string;
}
export interface Parsed {
  unit: Unit; rows: SRow[]; codes: Map<string, string>; pcRem: { code: string; rem: string }[]; contacts: { code: string; name: string; phones: string[] }[]; warnings: string[];
}
const sheetOf = (wb: ExcelJS.Workbook, name: string) => wb.worksheets.find((w) => w.name.trim().toLowerCase() === name);

export async function openBook(buf: Buffer): Promise<ExcelJS.Workbook> { const wb = new ExcelJS.Workbook(); await wb.xlsx.load(buf as unknown as ArrayBuffer); return wb; }
/** Which sheet is this? Ahmedabad's has the tabs "working" and "Party Code"; Ghaziabad's list has a tab "DATA". */
export function detectUnit(wb: ExcelJS.Workbook): Unit | null {
  if (sheetOf(wb, "working") && sheetOf(wb, "party code")) return "Ahmedabad";
  if (sheetOf(wb, "data")) return "Ghaziabad";
  return null;
}

export function parseBook(wb: ExcelJS.Workbook, unit: Unit): Parsed {
  const rows: SRow[] = []; const codes = new Map<string, string>(); const pcRem: { code: string; rem: string }[] = []; const contacts: Parsed["contacts"] = [];
  if (unit === "Ghaziabad") {
    sheetOf(wb, "data")!.eachRow((row, i) => {
      if (i < 6) return;
      const g = (n: number) => txt(row.getCell(n));
      const party = g(4); if (!party) return;
      const qin = num(row.getCell(10)) ?? 0; if (!qin && !g(5)) return;
      const d = dateOf(row.getCell(3));
      rows.push({ pkey: normName(party), party, code: "", job: g(1), chNo: g(2), recvd: d, chDate: d, inDate: d, roll: g(5), work: g(6) || null, ini: num(row.getCell(7)), fin: num(row.getCell(8)), fl: num(row.getCell(9)), qin: qin || 1,
        camb: g(12), hrd: g(13), thk: g(14), rub: g(15), jr: g(16), remark: g(19) || null, qout: num(row.getCell(11)) ?? 0, outNo: g(17) || NOT_REC, outDate: dateOf(row.getCell(18)), bill: "" });
    });
  } else {
    sheetOf(wb, "party code")!.eachRow((row, i) => { if (i < 2) return; const code = txt(row.getCell(1)); const name = txt(row.getCell(2)); if (code && name && !codes.has(code)) { codes.set(code, name); pcRem.push({ code, rem: txt(row.getCell(7)) }); } }); // a code listed twice (a "dead roll" block at the foot): the first row is the party
    sheetOf(wb, "working")!.eachRow((row, i) => {
      if (i < 2) return;
      const code = txt(row.getCell(6)); const roll = txt(row.getCell(8)); const qin = num(row.getCell(11));
      if (!code || !roll) return;
      const rr = readRoll(roll); const issue = dateOf(row.getCell(2)); const workCol = txt(row.getCell(12)); const bill = txt(row.getCell(15));
      rows.push({ pkey: code, party: codes.get(code) ?? txt(row.getCell(7)), code, job: txt(row.getCell(3)).replace(/^[!\s]+/, ""), chNo: txt(row.getCell(4)), recvd: issue, chDate: dateOf(row.getCell(5)) ?? issue, inDate: issue,
        roll: rr.roll, work: rr.work ?? (workCol || null), ini: num(row.getCell(9)) ?? rr.dia, fin: null, fl: num(row.getCell(10)) ?? rr.fl, qin: qin ?? 0, camb: "", hrd: "", thk: "", rub: "", jr: "",
        remark: ((qin ? "" : "Quantity left blank in the sheet. ") + workCol) || null, qout: num(row.getCell(14)) ?? 0, outNo: bill ? `Bill ${bill}` : NOT_REC, outDate: dateOf(row.getCell(13)), bill });
    });
    sheetOf(wb, "sheet2")?.eachRow((row, i) => { if (i < 2) return; const code = String(parseInt(txt(row.getCell(1)), 10) || ""); const name = txt(row.getCell(3)); const phones = [...new Set([4, 5, 6].map((c) => txt(row.getCell(c))).filter(Boolean))]; if (code && (name || phones.length)) contacts.push({ code, name, phones }); });
  }
  // dates that cannot be right (a typing slip like 2066) are listed, not changed
  const warnings: string[] = []; const today = new Date().toISOString().slice(0, 10); const soon = new Date(Date.now() + 45 * 864e5).toISOString().slice(0, 10);
  const bad = (d: string | null) => !!d && (d > soon || d < "2000-01-01");
  for (const r of rows) {
    if (bad(r.inDate)) warnings.push(`${r.party}: received date ${r.inDate} looks like a typing slip${r.chNo ? ` (challan ${r.chNo})` : ""}`);
    else if (bad(r.outDate)) warnings.push(`${r.party}: dispatch date ${r.outDate} looks like a typing slip${r.outNo !== NOT_REC ? ` (${r.outNo})` : ""}`);
    if (r.qout > r.qin && r.qin > 0) warnings.push(`${r.party}${r.job ? ` job ${r.job}` : ""}: ${r.qout} sent out but only ${r.qin} received (counted as ${r.qin})`);
  }
  void today;
  return { unit, rows, codes, pcRem, contacts, warnings: [...new Set(warnings)] };
}

/* ---------- what is in the app now, and what would change ---------- */
interface DbR { jc_id: number; party_name: string; party_code: string | null; client_id: number | null; chno: string | null; recvd: string | null; ro_id: number; job: string | null; roll: string | null; work: string | null; ini: number | null; fin: number | null; fl: number | null; qin: number; camb: string | null; hrd: string | null; thk: string | null; rub: string | null; jr: string | null; in_date: string | null; remark: string | null }
interface DbL { lid: number; roller_id: number; qty_out: number; did: number; outno: string; od: string | null; party_name: string | null }
interface DbCard { id: number; party_name: string; party_code: string | null; chno: string | null; recvd: string | null; client_id: number | null }

export interface Summary {
  unit: Unit; fileRows: number; fileIn: number; fileOut: number; filePending: number; appRows: number; appIn: number; appOut: number; appPending: number;
  newRollers: number; changedRollers: number; removedRollers: number; newlyOut: number; newlyOutQty: number; unchanged: number;
  unmatched: { party: string; n: number }[]; addCompanies: string[]; warnings: string[]; examples: string[]; needsConfirm: string | null; block: string | null;
}
interface Plan {
  parsed: Parsed; summary: Summary; q: Q; clients: { id: number; name: string }[];
  cidOf: (r: SRow) => number | null; codeClient: Map<string, number | null>; addCodes: string[];
  matchOf: Map<SRow, DbR>; ins: SRow[]; upd: { d: DbR; r: SRow }[]; moved: Set<SRow>; del: DbR[]; linesOf: Map<number, DbL[]>;
  cards: Map<string, DbCard>; dispatchByKey: Map<string, number>;
}

const cardKey = (pkey: string, chNo: string | null, recvd: string | null) => `${pkey}|${chNo ?? ""}|${recvd ?? ""}`;
const dKey = (unit: Unit, party: string | null, outNo: string, od: string | null) => { const p = normName(party ?? ""); return unit === "Ghaziabad" && outNo !== NOT_REC ? `${p}|${outNo}` : `${p}|${outNo}|${od ?? ""}`; };
const sameS = (a: unknown, b: unknown) => (a == null || a === "" ? "" : String(a)) === (b == null || b === "" ? "" : String(b));
const sameN = (a: unknown, b: unknown) => (a == null && b == null) || (a != null && b != null && Number(a) === Number(b));
const wantOf = (r: SRow) => ({ job: r.job || null, roll: r.roll || null, work: r.work || null, ini: r.ini, fin: r.fin, fl: r.fl, qin: r.qin, camb: r.camb || null, hrd: r.hrd || null, thk: r.thk || null, rub: r.rub || null, jr: r.jr || null, in_date: r.inDate, remark: r.remark });
const changed = (d: DbR, r: SRow) => { const w = wantOf(r); return !(sameS(d.job, w.job) && sameS(d.roll, w.roll) && sameS(d.work, w.work) && sameN(d.ini, w.ini) && sameN(d.fin, w.fin) && sameN(d.fl, w.fl) && sameN(d.qin, w.qin) && sameS(d.camb, w.camb) && sameS(d.hrd, w.hrd) && sameS(d.thk, w.thk) && sameS(d.rub, w.rub) && sameS(d.jr, w.jr) && sameS(d.in_date, w.in_date) && sameS(d.remark, w.remark)); };

async function buildPlan(parsed: Parsed, q: Q): Promise<Plan> {
  const { unit, rows } = parsed; const src = SOURCE[unit];
  const clients = await q<{ id: number; name: string; tally_name: string | null; party_code: string | null }>("SELECT id, name, tally_name, party_code FROM clients WHERE NOT hidden");
  const byKey = new Map<string, number>(); for (const c of clients) { byKey.set(normName(c.name), c.id); if (c.tally_name) byKey.set(normName(c.tally_name), c.id); }
  const byCode = new Map<string, number>(); for (const c of clients) if (c.party_code) byCode.set(c.party_code, c.id);
  const strong = (k: string): number | null => { let best = 0, id: number | null = null; for (const c of clients) { const r = score(k, normName(c.name)); if ((r.grade === "exact" || r.grade === "strong") && r.s > best) { best = r.s; id = c.id; } } return id; };

  // which company each row belongs to: first what the app already has for this party (a link made by hand stays), then the names
  const knownRows = await q<{ party_name: string; party_code: string | null; client_id: number }>("SELECT party_name, party_code, client_id FROM jobcards WHERE source=$1 AND client_id IS NOT NULL", [src]);
  const tally = new Map<string, Map<number, number>>();
  for (const c of knownRows) { const k = unit === "Ahmedabad" ? c.party_code ?? "" : normName(c.party_name); if (!k) continue; const m = tally.get(k) ?? tally.set(k, new Map()).get(k)!; m.set(c.client_id, (m.get(c.client_id) ?? 0) + 1); }
  const known = new Map<string, number>(); for (const [k, m] of tally) known.set(k, [...m].sort((a, b) => b[1] - a[1])[0][0]);
  const codeClient = new Map<string, number | null>(); const cache = new Map<string, number | null>();
  const clientOfName = (party: string) => {
    const k = normName(party); if (cache.has(k)) return cache.get(k)!;
    let id = known.get(k) ?? byKey.get(k) ?? null;
    if (!id) { const low = party.toLowerCase(); const al = ALIASES.find(([frag]) => low.includes(frag)); if (al) id = clients.find((c) => new RegExp(al[1], "i").test(c.name))?.id ?? null; }
    if (!id) id = strong(k);
    cache.set(k, id); return id;
  };
  if (unit === "Ahmedabad") {
    for (const code of new Set(rows.map((r) => r.code))) {
      const name = parsed.codes.get(code) ?? rows.find((r) => r.code === code)!.party; const k = normName(name);
      let id: number | null = known.get(code) ?? byKey.get(k) ?? byCode.get(code) ?? strong(k);
      if (!id) { // spelling slips ("Papres", "Industris"): nearly the same letters once spaces and punctuation are ignored
        const ck = k.replace(/\s+/g, ""); const sc = clients.map((c) => { const cc = normName(c.name).replace(/\s+/g, ""); return { id: c.id, r: 1 - lev(ck, cc) / Math.max(ck.length, cc.length, 1) }; }).sort((a, b) => b.r - a.r);
        if (sc[0] && sc[0].r >= 0.84 && (!sc[1] || sc[0].r - sc[1].r >= 0.04)) id = sc[0].id;
      }
      codeClient.set(code, id);
    }
  }
  const cidOf = (r: SRow) => (unit === "Ahmedabad" ? codeClient.get(r.code) ?? null : clientOfName(r.party));

  // what is stored now for this sheet
  const dbR = await q<DbR>(`SELECT jc.id AS jc_id, jc.party_name, jc.party_code, jc.client_id, jc.challan_in_no AS chno, jc.received_on::text AS recvd, ro.id AS ro_id, ro.roller_job_no AS job, ro.roll_name AS roll, ro.job_work AS work,
      ro.initial_dia AS ini, ro.finish_dia AS fin, ro.face_len AS fl, ro.qty_in AS qin, ro.camber AS camb, ro.hardness AS hrd, ro.thickness AS thk, ro.rubber_type AS rub, ro.journal_repair AS jr, ro.in_date::text AS in_date, ro.remark
    FROM jobcard_rollers ro JOIN jobcards jc ON jc.id=ro.jobcard_id WHERE jc.source=$1 ORDER BY jc.id, ro.line_no, ro.id`, [src]);
  const dbL = await q<DbL>("SELECT l.id AS lid, l.roller_id, l.qty_out, d.id AS did, d.challan_out_no AS outno, d.out_date::text AS od, d.party_name FROM jw_dispatch_lines l JOIN jw_dispatches d ON d.id=l.dispatch_id WHERE d.source=$1", [src]);
  const dbD = await q<{ id: number; outno: string; od: string | null; party_name: string | null }>("SELECT id, challan_out_no AS outno, out_date::text AS od, party_name FROM jw_dispatches WHERE source=$1 ORDER BY id", [src]);
  const dbC = await q<DbCard>("SELECT id, party_name, party_code, challan_in_no AS chno, received_on::text AS recvd, client_id FROM jobcards WHERE source=$1 ORDER BY id", [src]);
  const pk = (d: { party_name: string; party_code: string | null }) => (unit === "Ahmedabad" ? d.party_code ?? "" : normName(d.party_name));
  const cards = new Map<string, DbCard>(); for (const c of dbC) { const k = cardKey(pk(c), c.chno, c.recvd); if (!cards.has(k)) cards.set(k, c); }
  const dispatchByKey = new Map<string, number>(); for (const d of dbD) { const k = dKey(unit, d.party_name, d.outno, d.od); if (!dispatchByKey.has(k)) dispatchByKey.set(k, d.id); }
  const linesOf = new Map<number, DbL[]>(); for (const l of dbL) (linesOf.get(l.roller_id) ?? linesOf.set(l.roller_id, []).get(l.roller_id)!).push(l);

  // match every row of the sheet to a roller already in the app: exactly, or (when it has a job number) by party + challan + date + job number
  const full = (r: { pkey: string; chNo: string | null; recvd: string | null; job: string | null; roll: string | null; fl: number | null }) => `${cardKey(r.pkey, r.chNo, r.recvd)}|${r.job ?? ""}|${r.roll ?? ""}|${r.fl ?? ""}`;
  const loose = (r: { pkey: string; chNo: string | null; recvd: string | null; job: string | null }) => `${cardKey(r.pkey, r.chNo, r.recvd)}|${r.job ?? ""}`;
  const dbKeyed = dbR.map((d) => ({ d, pkey: pk({ party_name: d.party_name, party_code: d.party_code }), chNo: d.chno, recvd: d.recvd, job: d.job, roll: d.roll, fl: d.fl }));
  const byFull = new Map<string, DbR[]>(), byLoose = new Map<string, DbR[]>();
  for (const x of dbKeyed) { (byFull.get(full(x)) ?? byFull.set(full(x), []).get(full(x))!).push(x.d); if (x.job) (byLoose.get(loose(x)) ?? byLoose.set(loose(x), []).get(loose(x))!).push(x.d); }
  const used = new Set<number>(); const matchOf = new Map<SRow, DbR>();
  for (const r of rows) { const d = byFull.get(full(r))?.find((x) => !used.has(x.ro_id)); if (d) { used.add(d.ro_id); matchOf.set(r, d); } }
  for (const r of rows) { if (matchOf.has(r) || !r.job) continue; const d = byLoose.get(loose(r))?.find((x) => !used.has(x.ro_id)); if (d) { used.add(d.ro_id); matchOf.set(r, d); } }
  const loose3 = (r: { pkey: string; chNo: string | null; job: string | null }) => `${r.pkey}|${r.chNo ?? ""}|${r.job ?? ""}`;
  const byLoose3 = new Map<string, DbR[]>(); for (const x of dbKeyed) if (x.job && x.chNo) (byLoose3.get(loose3(x)) ?? byLoose3.set(loose3(x), []).get(loose3(x))!).push(x.d);
  const moved = new Set<SRow>();
  for (const r of rows) { if (matchOf.has(r) || !r.job || !r.chNo) continue; const d = byLoose3.get(loose3(r))?.find((x) => !used.has(x.ro_id)); if (d) { used.add(d.ro_id); matchOf.set(r, d); moved.add(r); } }
  const ins = rows.filter((r) => !matchOf.has(r));
  const upd = rows.filter((r) => matchOf.has(r) && (moved.has(r) || changed(matchOf.get(r)!, r))).map((r) => ({ d: matchOf.get(r)!, r }));
  const del = dbR.filter((d) => !used.has(d.ro_id));

  // dispatches: what the sheet says went out against what is recorded
  let newlyOut = 0, newlyOutQty = 0; const examples: string[] = [];
  for (const r of rows) {
    const q2 = Math.min(r.qout, r.qin); const d = matchOf.get(r); const old = d ? (linesOf.get(d.ro_id) ?? []).reduce((a, l) => a + l.qty_out, 0) : 0;
    if (q2 > old) { newlyOut++; newlyOutQty += q2 - old; if (examples.length < 6) examples.push(`Out: ${r.party} — ${r.roll}${r.job ? ` (job ${r.job})` : ""} × ${q2 - old}${r.outNo !== NOT_REC ? ` · ${r.outNo}` : ""}`); }
  }
  for (const r of ins.slice(0, 6)) examples.push(`In: ${r.party} — ${r.roll}${r.job ? ` (job ${r.job})` : ""} × ${r.qin}${r.inDate ? ` · ${r.inDate}` : ""}`);
  for (const d of del.slice(0, 3)) examples.push(`Gone from the sheet: ${d.party_name} — ${d.roll ?? "roller"}${d.job ? ` (job ${d.job})` : ""} × ${d.qin}`);

  // companies the sheet names that the app does not know
  const unm = new Map<string, number>(); const addCodes: string[] = [];
  if (unit === "Ghaziabad") { for (const r of rows) if (!cidOf(r)) unm.set(r.party, (unm.get(r.party) ?? 0) + 1); }
  else for (const [code, id] of codeClient) if (!id) addCodes.push(code);
  const fileIn = rows.reduce((a, r) => a + r.qin, 0), fileOut = rows.reduce((a, r) => a + Math.min(r.qout, r.qin), 0);
  const appIn = dbR.reduce((a, d) => a + d.qin, 0), appOut = dbL.reduce((a, l) => a + l.qty_out, 0);
  const summary: Summary = {
    unit, fileRows: rows.length, fileIn, fileOut, filePending: fileIn - fileOut, appRows: dbR.length, appIn, appOut, appPending: appIn - appOut,
    newRollers: ins.length, changedRollers: upd.length, removedRollers: del.length, newlyOut, newlyOutQty, unchanged: rows.length - ins.length - upd.length,
    unmatched: [...unm].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([party, n]) => ({ party, n })), addCompanies: addCodes.map((c) => parsed.codes.get(c) ?? c).slice(0, 20),
    warnings: parsed.warnings.slice(0, 15), examples, needsConfirm: null, block: null,
  };
  if (!rows.length) summary.block = `No rollers were found in this ${unit} sheet. ${unit === "Ghaziabad" ? "The roller rows should start on row 6 of the tab named DATA." : "The roller rows should be on the tab named working."}`;
  else if (dbR.length >= 50 && rows.length < dbR.length * 0.7) summary.needsConfirm = `This sheet has ${rows.length} rollers but the app has ${dbR.length} from the ${unit} sheet. ${del.length} would be taken off the dashboard. Is this the complete sheet?`;
  return { parsed, summary, q, clients, cidOf, codeClient, addCodes, matchOf, ins, upd, moved, del, linesOf, cards, dispatchByKey };
}

/* ---------- writing ---------- */
const UPLOAD_DIR = () => process.env.JW_UPLOAD_DIR ?? path.resolve(process.cwd(), "..", "data", "jobwork-uploads");
let busy = false;
async function ensureTable() {
  const db = await getDb();
  await db.query("CREATE TABLE IF NOT EXISTS jw_uploads (id serial PRIMARY KEY, unit text NOT NULL, filename text, saved_as text, at timestamptz NOT NULL DEFAULT now(), by_name text, rows int, qin int, qout int, summary jsonb)");
}

async function snapshot(unit: Unit, stamp: string): Promise<string> {
  const src = SOURCE[unit]; fs.mkdirSync(UPLOAD_DIR(), { recursive: true });
  const data = {
    jobcards: await query("SELECT * FROM jobcards WHERE source=$1", [src]),
    rollers: await query("SELECT ro.* FROM jobcard_rollers ro JOIN jobcards jc ON jc.id=ro.jobcard_id WHERE jc.source=$1", [src]),
    dispatches: await query("SELECT * FROM jw_dispatches WHERE source=$1", [src]),
    lines: await query("SELECT l.* FROM jw_dispatch_lines l JOIN jw_dispatches d ON d.id=l.dispatch_id WHERE d.source=$1", [src]),
  };
  const f = path.join(UPLOAD_DIR(), `${unit}-${stamp}-BEFORE.json`); fs.writeFileSync(f, JSON.stringify(data)); return f;
}

async function applyPlan(p: Plan, buf: Buffer, filename: string, by: string): Promise<void> {
  const { unit, rows } = p.parsed; const src = SOURCE[unit];
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 13).replace("T", "-");
  await snapshot(unit, stamp);
  fs.mkdirSync(UPLOAD_DIR(), { recursive: true }); const saved = path.join(UPLOAD_DIR(), `${unit}-${stamp}.xlsx`); fs.writeFileSync(saved, buf);
  const db = await getDb(); await ensureTable();
  await db.transaction(async (tx) => {
    const q: Q = async (sql, params = []) => (await tx.query(sql, params as unknown[])).rows as never;
    // companies the Ahmedabad sheet names that the app does not have are added as companies (customers of the Ahmedabad works), so every row has a home
    if (unit === "Ahmedabad") {
      for (const code of p.addCodes) {
        const name = p.parsed.codes.get(code)!;
        const ex = await q<{ id: number }>("SELECT id FROM clients WHERE lower(name)=lower($1)", [name]);
        const id = ex[0]?.id ?? (await q<{ id: number }>("INSERT INTO clients (name, serviced_from, market_type, customer_type, name_ok) VALUES ($1,'Ahmedabad','Domestic','Existing Customer',true) RETURNING id", [name]))[0].id;
        p.codeClient.set(code, id);
      }
      for (const [code, id] of p.codeClient) if (id) await q("UPDATE clients SET party_code=$2 WHERE id=$1 AND (party_code IS NULL OR party_code='' OR party_code=$2) AND NOT EXISTS (SELECT 1 FROM clients x WHERE x.party_code=$2 AND x.id<>$1)", [id, code]);
    }
    // rollers no longer on the sheet go (their dispatch lines with them)
    if (p.del.length) await q("DELETE FROM jobcard_rollers WHERE id = ANY($1::int[])", [p.del.map((d) => d.ro_id)]);
    // rollers whose details changed
    for (const { d, r } of p.upd) {
      const w = wantOf(r);
      await q("UPDATE jobcard_rollers SET roller_job_no=$2, roll_name=$3, job_work=$4, initial_dia=$5, finish_dia=$6, face_len=$7, qty_in=$8, camber=$9, hardness=$10, thickness=$11, rubber_type=$12, journal_repair=$13, in_date=$14, remark=$15 WHERE id=$1",
        [d.ro_id, w.job, w.roll, w.work, w.ini, w.fin, w.fl, w.qin, w.camb, w.hrd, w.thk, w.rub, w.jr, w.in_date, w.remark]);
    }
    const cardId = new Map<string, number>(); for (const [k, c] of p.cards) cardId.set(k, c.id);
    const cardFor = async (r: SRow) => {
      const ck = cardKey(r.pkey, r.chNo || null, r.recvd); let jc = cardId.get(ck);
      if (!jc) {
        jc = (await q<{ id: number }>("INSERT INTO jobcards (job_no, client_id, party_name, party_code, unit, challan_in_no, challan_in_date, received_on, source) VALUES (NULL,$1,$2,$3,$4,$5,$6,$7,$8) RETURNING id",
          [p.cidOf(r), r.party, unit === "Ahmedabad" ? r.code : null, unit, r.chNo || null, r.chDate, r.recvd, src]))[0].id; cardId.set(ck, jc);
      }
      return jc;
    };
    // a roller whose challan date was corrected in the sheet moves to the card of that date (it stays the same roller, with its note)
    for (const r of p.moved) { const d = p.matchOf.get(r)!; await q("UPDATE jobcard_rollers SET jobcard_id=$2 WHERE id=$1", [d.ro_id, await cardFor(r)]); }
    // a card that had no company yet and now has one
    for (const r of rows) { const d = p.matchOf.get(r); const cid = p.cidOf(r); if (d && !d.client_id && cid) { await q("UPDATE jobcards SET client_id=$2 WHERE id=$1 AND client_id IS NULL", [d.jc_id, cid]); d.client_id = cid; } }
    // new rollers (their card is the one already there for that challan, or a new one)
    const rollerId = new Map<SRow, number>(); for (const r of rows) { const d = p.matchOf.get(r); if (d) rollerId.set(r, d.ro_id); }
    for (const r of p.ins) {
      const jc = await cardFor(r);
      const w = wantOf(r);
      rollerId.set(r, (await q<{ id: number }>(
        `INSERT INTO jobcard_rollers (jobcard_id, line_no, roller_job_no, roll_name, job_work, initial_dia, finish_dia, face_len, qty_in, camber, hardness, thickness, rubber_type, journal_repair, in_date, remark)
         VALUES ($1,(SELECT COALESCE(max(line_no),0)+1 FROM jobcard_rollers WHERE jobcard_id=$1),$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
        [jc, w.job, w.roll, w.work, w.ini, w.fin, w.fl, w.qin, w.camb, w.hrd, w.thk, w.rub, w.jr, w.in_date, w.remark]))[0].id);
    }
    // rollers sent out: only what differs from what is recorded is rewritten
    const dispatchId = new Map(p.dispatchByKey);
    for (const r of rows) {
      const ro = rollerId.get(r)!; const q2 = Math.min(r.qout, r.qin); const old = p.linesOf.get(ro) ?? [];
      const dk = dKey(unit, r.party, r.outNo, r.outDate);
      if (q2 > 0 && old.length === 1 && old[0].qty_out === q2 && dKey(unit, old[0].party_name, old[0].outno, old[0].od) === dk) continue;
      if (q2 <= 0 && !old.length) continue;
      if (old.length) await q("DELETE FROM jw_dispatch_lines WHERE id = ANY($1::int[])", [old.map((l) => l.lid)]);
      if (q2 > 0) {
        let did = dispatchId.get(dk);
        if (!did) { did = (await q<{ id: number }>("INSERT INTO jw_dispatches (challan_out_no, out_date, client_id, party_name, invoice_no, source) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id", [r.outNo, r.outDate, p.cidOf(r), r.party, unit === "Ahmedabad" ? r.bill || null : null, src]))[0].id; dispatchId.set(dk, did); }
        await q("INSERT INTO jw_dispatch_lines (dispatch_id, roller_id, qty_out) VALUES ($1,$2,$3)", [did, ro, q2]);
      }
    }
    // tidy: a card with no rollers left, a dispatch with no lines left
    await q("DELETE FROM jobcards WHERE source=$1 AND NOT EXISTS (SELECT 1 FROM jobcard_rollers ro WHERE ro.jobcard_id=jobcards.id)", [src]);
    await q("DELETE FROM jw_dispatches WHERE source=$1 AND NOT EXISTS (SELECT 1 FROM jw_dispatch_lines l WHERE l.dispatch_id=jw_dispatches.id)", [src]);
    if (unit === "Ahmedabad") {
      // a dispatch "Bill 123" is tied to the Tally jobwork invoice of that number when one is there
      const tally = await q<{ id: number; invoice_no: string; client_id: number }>("SELECT i.id, i.invoice_no, e.client_id FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE i.tally_guid IS NOT NULL AND i.invoice_no LIKE 'J/%'");
      const open = await q<{ id: number; outno: string; od: string; client_id: number }>("SELECT id, challan_out_no AS outno, out_date::text AS od, client_id FROM jw_dispatches WHERE source=$1 AND invoice_id IS NULL AND challan_out_no LIKE 'Bill %' AND client_id IS NOT NULL AND out_date IS NOT NULL", [src]);
      for (const d of open) {
        const fy = +d.od.slice(0, 4) - (+d.od.slice(5, 7) < 4 ? 1 : 0); const tag = `J/${String(fy).slice(2)}-${String(fy + 1).slice(2)}/`; const n = parseInt(d.outno.slice(5).replace(/\D/g, ""), 10);
        const hit = tally.find((t) => t.client_id === d.client_id && t.invoice_no.startsWith(tag) && parseInt(t.invoice_no.slice(tag.length), 10) === n);
        if (hit) await q("UPDATE jw_dispatches SET invoice_id=$2, invoice_no=$3 WHERE id=$1", [d.id, hit.id, hit.invoice_no]);
      }
      // the party notes (P CLOSED, DAD ROLL) and contact people from the sheet's other tabs
      for (const x of p.parsed.pcRem) { if (!x.rem) continue; const id = p.codeClient.get(x.code); if (id) await q("UPDATE clients SET jw_remark=$2 WHERE id=$1", [id, x.rem]); await q("UPDATE jobcards SET jw_remark=$2 WHERE party_code=$1 AND source=$3", [x.code, x.rem, src]); }
      for (const c of p.parsed.contacts) {
        const cid = p.codeClient.get(c.code); if (!cid) continue;
        const ex = await q<{ id: number }>("SELECT id FROM contacts WHERE client_id=$1 AND (lower(name)=lower($2) OR phone ILIKE '%'||$3||'%') LIMIT 1", [cid, c.name || "~", c.phones[0] ?? "~"]);
        if (ex[0]) await q("UPDATE contacts SET phone=COALESCE(NULLIF(phone,''),$2) WHERE id=$1", [ex[0].id, c.phones.join("; ") || null]);
        else await q("INSERT INTO contacts (client_id, name, phone, is_primary) VALUES ($1,$2,$3,false)", [cid, c.name || null, c.phones.join("; ") || null]);
      }
    }
    await q("INSERT INTO jw_uploads (unit, filename, saved_as, by_name, rows, qin, qout, summary) VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)", [unit, filename, saved, by, p.summary.fileRows, p.summary.fileIn, p.summary.fileOut, JSON.stringify(p.summary)]);
  });
  clearCache();
}

export interface SheetResult { name: string; unit: Unit | null; error?: string; summary?: Summary; applied?: boolean }
/** One uploaded file: mode "preview" only reads and compares; "apply" writes (after a snapshot of what was there). */
export async function processSheet(buf: Buffer, filename: string, mode: "preview" | "apply", opts: { force?: boolean; by?: string } = {}): Promise<SheetResult> {
  let wb: ExcelJS.Workbook;
  try { wb = await openBook(buf); } catch { return { name: filename, unit: null, error: "I could not open this file. It must be an Excel .xlsx file (in Excel: File → Save As → Excel Workbook)." }; }
  const unit = detectUnit(wb);
  if (!unit) return { name: filename, unit: null, error: `I could not tell which sheet this is. The Ghaziabad list has a tab named DATA; the Ahmedabad tracker has tabs named working and Party Code. This file has: ${wb.worksheets.map((w) => w.name).join(", ") || "no tabs"}.` };
  let parsed: Parsed;
  try { parsed = parseBook(wb, unit); } catch (e) { return { name: filename, unit, error: `The ${unit} sheet could not be read (${String((e as Error).message ?? e).slice(0, 120)}).` }; }
  if (mode === "apply") {
    if (busy) return { name: filename, unit, error: "Another upload is being loaded right now. Try again in a minute." };
    busy = true;
    try {
      await ensureTable();
      const plan = await buildPlan(parsed, plainQ);
      if (plan.summary.block) return { name: filename, unit, summary: plan.summary, error: plan.summary.block };
      if (plan.summary.needsConfirm && !opts.force) return { name: filename, unit, summary: plan.summary, error: "Please confirm this one first: " + plan.summary.needsConfirm };
      await applyPlan(plan, buf, filename, opts.by ?? "");
      return { name: filename, unit, summary: (await buildPlan(parsed, plainQ)).summary, applied: true };
    } catch (e) { return { name: filename, unit, error: `Nothing was changed. ${String((e as Error).message ?? e).slice(0, 200)}` }; }
    finally { busy = false; }
  }
  return { name: filename, unit, summary: (await buildPlan(parsed, plainQ)).summary };
}

/** When each sheet was last loaded (for the Jobwork page). */
export async function uploadStatus(): Promise<{ unit: Unit; at: string | null; name: string | null; viaUpload: boolean }[]> {
  await ensureTable();
  const out: { unit: Unit; at: string | null; name: string | null; viaUpload: boolean }[] = [];
  for (const unit of ["Ghaziabad", "Ahmedabad"] as Unit[]) {
    const u = (await query<{ at: string; filename: string | null }>("SELECT at::text AS at, filename FROM jw_uploads WHERE unit=$1 ORDER BY at DESC LIMIT 1", [unit]))[0];
    if (u) { out.push({ unit, at: u.at, name: u.filename, viaUpload: true }); continue; }
    const f = (await query<{ m: string | null }>("SELECT max(created_at)::text AS m FROM jobcards WHERE source=$1", [SOURCE[unit]]))[0];
    out.push({ unit, at: f?.m ?? null, name: null, viaUpload: false });
  }
  return out;
}
