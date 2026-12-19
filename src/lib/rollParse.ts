// Reads roll lines (type, coating, size, quantity) and the kind of work out of an enquiry mail, so the enquiry is ready to quote.
// It only fills what the mail actually says; anything it can't read stays empty for a person to type.
export interface ParsedRoll { roll_type: string | null; coating: string | null; qty: number; dia: number | null; fl: number | null; other_spec: string | null; drawing_no: string | null; drawing_file?: string | null; notes?: Record<string, "unsure"> }
export interface ParsedMail { rolls: ParsedRoll[]; work: string[]; type: "jobwork" | "new_roll"; fromDrawings?: boolean; typeUnsure?: boolean }

const STOP = new Set(["the", "a", "an", "of", "on", "for", "our", "your", "these", "those", "following", "all", "each", "new", "old", "same", "with", "and", "to", "in", "at", "by", "from", "per", "any", "this", "that", "such"]);
const SIZE = /(?:Ø|ø|⌀|dia(?:meter)?\.?|(?<![A-Za-z])O\.?D\.?)\s*[-:–]?\s*(?:Ø|ø|⌀)?\s*(\d{2,4}(?:\.\d+)?)\s*(?:mm)?\s*(?:[xX×*]|by)\s*(\d{3,5}(?:\.\d+)?)\s*(?:mm)?/gi;
const SIZE_BARE = /(\d{2,4}(?:\.\d+)?)\s*(?:mm)?\s*[xX×*]\s*(\d{3,5}(?:\.\d+)?)\s*mm/gi;
const DRG = /DRG\.?\s*NO\.?\s*[-:]?\s*([A-Z0-9][A-Z0-9-]{4,})/i;
/** "MILLTEX CUTTER ROLL-" written in capitals in a purchase-request table. */
const CAPS_ROLL = /([A-Z][A-Z0-9 ]{2,40}?\bROLL(?:ER)?S?)\s*[-–:]/g;
const QTY = /\b(\d{1,3})\s*(?:nos?\.?|pcs?\.?|numbers?|sets?)\b/gi;
const COATING = /(hard\s+chrom(?:e|ium)|chrom(?:e|ium)\s+(?:plating|coating)|tungsten\s+carbide|ceramic|polyurethane|\bPU\b|rubber|nylon|stainless|hvof|plasma|epoxy)/i;

/** The sender's own words, without the quoted conversation below them. */
function ownText(body: string): string {
  const out: string[] = [];
  for (const l of body.replace(/\r/g, "").split("\n")) {
    if (/^\s*>/.test(l) || /^\s*On .{5,200}wrote:\s*$/i.test(l) || /^\s*-{2,}\s*(original|forwarded)/i.test(l) || /^\s*_{5,}\s*$/.test(l)) break;
    out.push(l);
  }
  return out.join("\n");
}

const titleCase = (s: string) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

function rollNoun(text: string): string | null {
  for (const m of text.matchAll(/\b((?:[A-Za-z][A-Za-z-]+\s+){0,2})(rolls?|rollers?)\b/gi)) {
    const words = m[1].trim().split(/\s+/).filter(Boolean);
    const keep: string[] = [];
    for (let i = words.length - 1; i >= 0; i--) { if (STOP.has(words[i].toLowerCase())) break; keep.unshift(words[i]); }
    const noun = [...keep, m[2].replace(/s$/i, "")].join(" ").replace(/\s+/g, " ").trim();
    if (keep.length) return titleCase(noun);
  }
  return null;
}

const DRAWING_EXT = /\.(pdf|dwg|dxf|png|jpe?g|tiff?)$/i;
const NOT_A_DRAWING = /(quot|offer|invoice|purchase\s*order|\bpo\b|gst|letter|profile|catalog|brochure|statement|receipt|payment)/i;

/** "19780-ALUMINIUM PAPER ROLL-13-10-2026.pdf" -> drawing 19780, roller "Aluminium Paper Roll". */
const GENERIC_IMG = /^(image|img|scan|photo|picture|screenshot|untitled|attachment|outlook[-\w]*)[\s_-]*\d*\.(png|jpe?g|gif|bmp|webp)$/i; // pasted pictures and signature logos, not named drawings
function fromFileName(file: string): { drawing_no: string | null; roller: string | null } {
  if (GENERIC_IMG.test(file.trim())) return { drawing_no: null, roller: null };
  const base = file.replace(DRAWING_EXT, "").replace(/\s*\(\d+\)\s*$/, "");
  const noDate = base.replace(/[-_ ]+\d{1,2}[-.]\d{1,2}[-.]\d{2,4}\s*$/, "");
  const m = /^\s*([0-9][0-9A-Za-z._/]{2,})[-_ ]+(.*)$/.exec(noDate);
  const drawing_no = m ? m[1] : /^[0-9][0-9A-Za-z._-]{2,}$/.test(noDate) ? noDate : null;
  const rest = (m ? m[2] : drawing_no ? "" : noDate).replace(/[_]+/g, " ").trim();
  const roller = /[A-Za-z]{3,}/.test(rest) ? titleCase(rest.replace(/\s+/g, " ")) : null;
  return { drawing_no, roller };
}

export function parseMail(subject: string | null, body: string | null, atts: { filename: string }[] = []): ParsedMail {
  const text = ownText(body ?? "").replace(/\s+/g, " ").trim().slice(0, 6000);
  const all = `${subject ?? ""}. ${text}`;

  const work: string[] = [];
  if (/\b(re-?coat|coating|re-?plat|plating|re-?rubber|rubberi[sz]|re-?lining)/i.test(all)) work.push("Recoating");
  if (/\b(re-?grind|grinding|regrinding)/i.test(all)) work.push("Grinding");
  if (/\b(repair|rebuild|refurbish|overhaul|journal|re-?machin|welding|straighten)/i.test(all)) work.push("Repair");
  const named = atts.filter((a) => DRAWING_EXT.test(a.filename) && !NOT_A_DRAWING.test(a.filename));
  const drawingFiles = named.some((a) => !GENERIC_IMG.test(a.filename.trim())) ? named.filter((a) => !GENERIC_IMG.test(a.filename.trim())) : named; // when named drawings exist, "image.png" pictures are ignored
  const asksFromDrawings = drawingFiles.length > 0 && /\b(drawings?|lowest\s+quote|quote\s+with\s+break)/i.test(all);
  const isNew = (/\b(new\s+rolls?|manufactur|fabricat|supply\s+of|fresh\s+rolls?|offer\s+of\s+new)/i.test(all) || asksFromDrawings) && work.length === 0;

  // sizes, in the order they appear
  const hits: { at: number; end: number; dia: number; fl: number }[] = [];
  for (const m of text.matchAll(SIZE)) hits.push({ at: m.index!, end: m.index! + m[0].length, dia: parseFloat(m[1]), fl: parseFloat(m[2]) });
  if (!hits.length) for (const m of text.matchAll(SIZE_BARE)) hits.push({ at: m.index!, end: m.index! + m[0].length, dia: parseFloat(m[1]), fl: parseFloat(m[2]) });

  const globalQty = [...text.matchAll(QTY)].map((m) => parseInt(m[1], 10));
  const type = rollNoun(subject ?? "") ?? rollNoun(text);
  const coating = (() => { const m = COATING.exec(all); return m ? titleCase(m[1].replace(/\s+/g, " ")) : null; })();
  const spec = text.split(/(?<=[.;])\s+/).filter((s) => /\b(micron|rpm|balanc|thickness|hardness|finish|tolerance|shore)\b/i.test(s)).join(" ").slice(0, 300) || null;

  const rolls: ParsedRoll[] = [];
  hits.forEach((h, i) => {
    const seg = text.slice(h.end, i + 1 < hits.length ? hits[i + 1].at : h.end + 70);
    const q = /\b(\d{1,3})\s*(?:nos?\.?|pcs?\.?|numbers?|sets?)\b/i.exec(seg);
    const qty = q ? parseInt(q[1], 10) : globalQty.length === 1 && hits.length === 1 ? globalQty[0] : globalQty.length === hits.length ? globalQty[i] : 1;
    const before = text.slice(i === 0 ? 0 : hits[i - 1].end, h.at);
    const caps = [...before.matchAll(CAPS_ROLL)].pop()?.[1];
    const drg = DRG.exec(seg)?.[1] ?? null;
    rolls.push({ roll_type: caps ? titleCase(caps.replace(/\s+/g, " ").trim()) : type, coating, qty: qty || 1, dia: h.dia, fl: h.fl, other_spec: i === 0 ? spec : null, drawing_no: drg });
  });
  if (!rolls.length && (type || coating)) rolls.push({ roll_type: type, coating, qty: globalQty[0] ?? 1, dia: null, fl: null, other_spec: spec, drawing_no: DRG.exec(text)?.[1] ?? null });

  // the mail gives no sizes but sends drawings: every drawing is one roll line (sizes and quantities are inside the drawing)
  const sized = rolls.some((r) => r.dia && r.fl);
  if (!sized && drawingFiles.length > 0 && (asksFromDrawings || drawingFiles.length >= 2)) {
    const lines: ParsedRoll[] = drawingFiles.map((a) => {
      const f = fromFileName(a.filename);
      const notes: Record<string, "unsure"> = { qty: "unsure" };
      if (f.roller) notes.roll_type = "unsure";
      return { roll_type: f.roller, coating: null, qty: 1, dia: null, fl: null, other_spec: null, drawing_no: f.drawing_no, drawing_file: a.filename, notes };
    });
    return { rolls: lines, work, type: isNew ? "new_roll" : "jobwork", fromDrawings: true, typeUnsure: asksFromDrawings && work.length === 0 };
  }
  return { rolls, work, type: isNew ? "new_roll" : "jobwork" };
}
