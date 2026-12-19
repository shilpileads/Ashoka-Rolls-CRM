// Reads a roller TABLE out of a client's mail (the HTML of the mail), row by row, exactly as the client wrote it. No AI, no cost.
// One row of the table = one roller line. Nothing is calculated or guessed: a size that is not one plain number is kept as text in the details.
// Only a table with its own size columns (diameter, face length or size) is read here. A table that lists names and quantities with the sizes
// inside the description (purchase-request tables) is left to the AI reader, which can take the sizes out of the words.
import { WORK_KINDS } from "./rollSpec";

export interface TableRoll {
  roll_type: string | null; qty: number; job_kind: string | null;
  dia: number | null; fl: number | null; oal: number | null; bearing_centre: number | null; shell_od: number | null; shell_thk: number | null; shaft_od: number | null; shaft_len: number | null;
  coating: string | null; coating_thickness: string | null; hardness: string | null; bearing_no: string | null; drawing_no: string | null;
  repair_work: string | null; other_spec: string | null;
}

type Col = "sl" | "name" | "dia" | "fl" | "size" | "qty" | "oal" | "bearing_centre" | "bearing_no" | "coating" | "coating_thickness" | "hardness" | "drawing_no" | "shell_od" | "shell_thk" | "shaft_od" | "shaft_len" | "damage" | "work" | "remarks" | "other";

const ENT: Record<string, string> = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", oslash: "ø", Oslash: "Ø", times: "×", deg: "°", ndash: "–", mdash: "—", rsquo: "'", lsquo: "'", ldquo: '"', rdquo: '"' };
const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (all, e: string) => {
  if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : all; }
  return ENT[e] ?? ENT[e.toLowerCase()] ?? all;
});
const clean = (s: string) => decode(s).replace(/[ ​﻿]/g, " ").replace(/\s+/g, " ").trim();

/** Every table of the mail as rows of cell texts (a table inside a table is its own table). Quoted older mails below are left out. */
export function htmlTables(html: string): string[][][] {
  const src = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, " ")
    .split(/<div[^>]+class=["'][^"']*gmail_quote[^"']*["']|<blockquote\b|<div[^>]+id=["']?(?:appendonsend|divRplyFwdMsg)/i)[0];
  type T = { rows: string[][]; row: string[] | null; cell: string | null; span: number };
  const stack: T[] = [], done: string[][][] = [];
  const endCell = (t: T) => { if (t.cell === null) return; (t.row ??= []).push(clean(t.cell)); for (let i = 1; i < t.span; i++) t.row.push(""); t.cell = null; t.span = 1; };
  const endRow = (t: T) => { endCell(t); if (t.row?.length) t.rows.push(t.row); t.row = null; };
  for (const m of src.matchAll(/<(\/?)([a-zA-Z][\w:-]*)([^>]*)>|([^<]+|<)/g)) {
    const [, close, tag, attrs, text] = m;
    const t = stack[stack.length - 1];
    if (text !== undefined) { if (t && t.cell !== null) t.cell += text; continue; }
    const name = tag.toLowerCase();
    if (name === "table") {
      if (!close) stack.push({ rows: [], row: null, cell: null, span: 1 });
      else if (t) { endRow(t); done.push(t.rows); stack.pop(); }
    } else if (!t) continue;
    else if (name === "tr") { endRow(t); if (!close) t.row = []; }
    else if (name === "td" || name === "th") { endCell(t); if (!close) { t.cell = ""; t.span = Math.min(20, Number(/colspan\s*=\s*["']?(\d+)/i.exec(attrs)?.[1] ?? 1) || 1); } }
    else if (t.cell !== null && /^(br|p|div|li)$/.test(name)) t.cell += " ";
  }
  while (stack.length) { const t = stack.pop()!; endRow(t); done.push(t.rows); }
  return done.filter((r) => r.length > 1);
}

/** What a column heading means. The order matters: "damage details" is damage, "work description" is work, "existing roll dia" is the diameter. */
function colOf(h: string): Col {
  const s = h.toLowerCase().replace(/[._:()\[\]*-]+/g, " ").replace(/\s+/g, " ").trim();
  if (!s) return "other";
  if (/^(s ?l|s ?r|s) ?(no)?$|^(sl|sr|serial) ?(no|number)\b|^#$|^item no$|^no$/.test(s)) return "sl";
  if (/bearing.*(cent|c ?\/ ?c|\bcc\b)|(cent(re|er)).*distance/.test(s)) return "bearing_centre";
  if (/bearing/.test(s)) return "bearing_no";
  if (/(coat\w*|rubber|cover|lining).*(thk|thick)/.test(s)) return "coating_thickness";
  if (/(shell|pipe).*(thk|thick)/.test(s)) return "shell_thk";
  if (/shaft.*(dia|\bod\b)/.test(s)) return "shaft_od";
  if (/shaft.*len/.test(s)) return "shaft_len";
  if (/(shell|pipe).*(dia|\bod\b)/.test(s)) return "shell_od";
  if (/hardness|shore/.test(s)) return "hardness";
  if (/drawing|\bdrg\b|\bdwg\b/.test(s)) return "drawing_no";
  if (/face ?(length|len|width)|^f ?l\b|\bfl\b/.test(s)) return "fl";
  if (/(over ?all|total) ?(roll )?len|\boal\b/.test(s)) return "oal";
  if (/\bqty\b|quantity|^nos?\b.*(roll|pcs)|^nos$|no of (rolls?|pcs|nos)/.test(s)) return "qty";
  if (/damage|problem|defect|observation|condition|status|fault/.test(s)) return "damage";
  if (/\bwork\b|\bjob\b|action|scope|requirement|repair/.test(s)) return "work";
  if (/^(coating|rubber|cover|lining)\b|type of (coating|rubber)|(coating|rubber) (type|material|grade)/.test(s)) return "coating";
  if (/\bsize\b|dimension/.test(s)) return "size";
  if (/\bdia\b|diameter|\bod\b|outer/.test(s)) return "dia";
  if (/(roll(er)?) ?(position|name|type|description|detail)|^position|particular|description|equipment|^roll(er)?s?\b|^item\b|name/.test(s)) return "name";
  if (/remark|note|material|\bmoc\b|length|make|machine|location/.test(s)) return "remarks";
  return "other";
}

/** "270mm", "Ø 270", "3,750 mm" -> the number. Two numbers, other units or words -> null (kept as text). */
function oneNumber(v: string): number | null {
  const m = /^(?:ø|⌀|dia\.?|od)?\s*[:\-]?\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?\s*(?:mm\.?)?\s*(?:ø|dia\.?)?$/i.exec(v.trim());
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, "") + (m[2] ?? ""));
  return n > 0 ? n : null;
}

/** The kind of work, only from what the client wrote in the work columns. */
export function kindFromWords(words: string): string | null {
  const k = [
    /\bre-?coat|\bcoat(ing)?\b|rubber(i[sz]|\s*lining)|\bre-?rubber|\blining\b/i.test(words) ? "Recoating" : "",
    /grind/i.test(words) ? "Grinding" : "",
    /\brepair|journal|\bshaft\b|weld|thread|thred|rebuild|straighten/i.test(words) ? "Repair" : "",
  ].filter(Boolean).join(" + ");
  return WORK_KINDS.includes(k) ? k : null;
}
/** The kinds of all the lines put together ("Recoating" + "Grinding" -> "Recoating + Grinding"). */
export const joinKinds = (kinds: (string | null)[]) => kindFromWords(kinds.filter(Boolean).join(" ").replace(/Recoating/g, "recoat"));

const titled = (s: string) => s.replace(/(^|[\s/(-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());
const ROLLISH = /roll|idler|drum|cylinder|journal/i;

function readOne(rows: string[][]): TableRoll[] {
  for (let h = 0; h < Math.min(6, rows.length - 1); h++) {
    const heads = rows[h], cols = heads.map(colOf);
    const has = (c: Col) => cols.includes(c);
    if (!has("name") || !(has("dia") || has("fl") || has("size"))) continue;
    const out: TableRoll[] = [];
    let rollish = ROLLISH.test(heads[cols.indexOf("name")]) || ROLLISH.test(rows.slice(0, h).flat().join(" "));
    for (const row of rows.slice(h + 1)) {
      const r: TableRoll = { roll_type: null, qty: 1, job_kind: null, dia: null, fl: null, oal: null, bearing_centre: null, shell_od: null, shell_thk: null, shaft_od: null, shaft_len: null, coating: null, coating_thickness: null, hardness: null, bearing_no: null, drawing_no: null, repair_work: null, other_spec: null };
      const extra: string[] = [], works: string[] = [];
      let sized = false, counted = false;
      cols.forEach((c, i) => {
        const v = (row[i] ?? "").trim();
        if (!v || /^(-+|—|–|na|n\/a|nil)$/i.test(v)) return;
        const label = heads[i] ? titled(heads[i].toLowerCase()) : "";
        const keep = () => extra.push(label ? `${label}: ${v}` : v);
        if (c === "sl") return;
        if (c === "name") { if (r.roll_type) keep(); else r.roll_type = titled(v).slice(0, 120); }
        else if (c === "dia" || c === "fl" || c === "oal" || c === "bearing_centre" || c === "shell_od" || c === "shell_thk" || c === "shaft_od" || c === "shaft_len") {
          const n = oneNumber(v); sized = sized || /\d/.test(v);
          if (n !== null && r[c] === null) r[c] = n; else keep();   // a second diameter column, "270/280" or another unit stays as written
        } else if (c === "size") {
          const m = /^(?:ø|⌀|dia\.?)?\s*(\d+(?:\.\d+)?)\s*(?:mm)?\s*(?:ø|dia\.?)?\s*[x×*]\s*(\d+(?:\.\d+)?)\s*(?:mm)?\s*(?:fl|f\.l\.?)?$/i.exec(v); sized = sized || /\d/.test(v);
          if (m && r.dia === null && r.fl === null) { r.dia = Number(m[1]); r.fl = Number(m[2]); } else keep();
        } else if (c === "qty") {
          const m = /^0*(\d{1,5})(?:\.0+)?\s*(?:no'?s?\.?|pcs?\.?|pieces?|sets?|rolls?|ea\.?|each|units?)?$/i.exec(v);
          if (m && Number(m[1]) > 0) { r.qty = Number(m[1]); counted = true; } else keep();
        } else if (c === "work") { works.push(v); }
        else if (c === "damage") extra.unshift(`Damage: ${v}`);
        else if (c === "coating" || c === "coating_thickness" || c === "hardness" || c === "bearing_no" || c === "drawing_no") { if (r[c]) keep(); else r[c] = v.slice(0, 200); }
        else keep();
      });
      if (!r.roll_type || /^(grand )?total\b|\b(deadline|terms|payment|delivery|validity|freight|insurance|gst)\b/i.test(r.roll_type) || r.roll_type.toLowerCase() === heads[cols.indexOf("name")].toLowerCase()) continue;   // a total line, or the heading repeated
      if (!sized && !counted) continue;   // a section title or a note inside the table
      r.repair_work = works.join("; ").slice(0, 500) || null;
      r.other_spec = extra.join("; ").slice(0, 500) || null;
      r.job_kind = kindFromWords(works.join(" "));
      rollish = rollish || ROLLISH.test(r.roll_type);
      out.push(r);
    }
    if (out.length && rollish) return out.slice(0, 100);
  }
  return [];
}

/** The roller lines of the first mail table that is a roller list; empty when there is none. */
export function rollsFromTable(html: string | null | undefined): TableRoll[] {
  if (!html || !/<table/i.test(html)) return [];
  let best: TableRoll[] = [];
  for (const t of htmlTables(html)) { const r = readOne(t); if (r.length > best.length) best = r; }
  return best;
}
