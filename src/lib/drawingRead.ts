// Reads an engineering drawing (PDF or image) with Claude and returns the roll details printed on it.
// Everything it returns is a SUGGESTION: the form marks it "read from the drawing" and a person can change any of it.
import fs from "node:fs";
import path from "node:path";
import { safeAttachmentPath } from "./files";
import { one, run } from "./db";

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";
export const drawingReadConfigured = () => !!process.env.ANTHROPIC_API_KEY?.trim();

export interface DrawingRoll { values: Record<string, string | number | null>; unsure: string[] }
export interface DrawingRead { values: Record<string, string | number | null>; unsure: string[]; notes: string | null; rolls: DrawingRoll[]; usage?: { input: number; output: number } }

const KEYS = ["price_each", "quantity", "roller_type", "dia", "fl", "oal", "shell_od", "shell_thk", "id_mm", "hub_od", "shaft_od", "shaft_len", "bearing_no", "sleeve", "bearing_centre",
  "drawing_no", "journal_type", "journal_lens", "construction", "roll_material", "camber", "drilling", "coating", "coating_thickness", "hardness", "shell_material", "shaft_material", "dyn_balancing", "other_spec"];

const PROMPT = `You are reading an engineering drawing sent to a paper-mill roll manufacturer who also makes related parts (bearing housings, covers, shafts, journals, gudgeons). The drawing may be of a roll OR of one of those parts, in any language (Spanish, German, Portuguese...) and in inches or millimetres.
Read ONLY what is printed on the drawing; never guess. Reply with ONE JSON object and nothing else, shaped like this:
{"rolls":[{<keys>, "unsure":[...]}], "notes":"..."}
Give ONE entry in "rolls" for EACH item the sheet shows (if it shows three, give three entries, each with its own sizes; if it shows one, give one).
Keys inside each entry: ${KEYS.join(", ")}.
Rules: all sizes are plain numbers in millimetres (no units, no text). If the drawing is in inches, multiply by 25.4 and round to 0.1, and say so in "notes". "dia" is the roll body outside diameter, "fl" the face (body) length, "oal" the overall length including journals.
"price_each" is the price in rupees for ONE piece, only if the sheet or picture states a price (for example "price Rs. 41,50,000/-" or "Rs 31,87,000 each"): a plain number, never written into "other_spec". If it shows two alternative prices for the same item (an "option"), give one entry per option, each with its own price_each, and start that entry's "other_spec" with "Option A" / "Option B" as written.
"quantity" is the number of pieces if the drawing states it (e.g. "Qty 02 Nos"). Use null for anything not shown.
"roller_type" is what the item is, as written on the drawing, translated into English: "Couch Roll" (keep every word of the title, including a prefix such as "M.G." or "Y.D." and the word "Touch", e.g. "M.G. Touch Roll"; leave out the bracket with the machine, like "(PM-3)"), or "Bearing Housing" for "Caja porta rodamiento", "Bearing Housing Cover" for a front cover, "Shaft", "Gudgeon". Never leave it null: the title block always says what the part is.
If the item is NOT a roll (a housing, cover, shaft...), leave dia and fl null unless they truly apply, and instead fill: "shell_material" = the material ("Stainless steel 304"), "bearing_no" = any bearing it takes (e.g. "SKF 22312"), and "other_spec" = ONE short line of the main sizes and specifics a person needs to quote it, in millimetres, e.g. "Overall 317.5 x 209.6 mm, bore 130 mm G6, welded stainless, 2 slotted mounting holes". Also use "oal" for the longest overall size.
"drawing_no" is the drawing or part number printed in the title block (for example "PM3-317"); if the block shows none, use the number at the start of the file name or null.
For NEW rolls, also read these (null when not shown):
"shell_od" is the PIPE (shell) outside diameter only if the drawing gives it as a separate size from the finished diameter "dia"; never copy "dia" into it.
"shaft_od" is the shaft diameter at the roll ends that goes into the hub: take the LARGEST journal / stub-shaft diameter shown at the ends (for example the shoulder), not the smaller bearing seat.
"journal_lens" is the lengths of the journal steps on ONE side of the roll, from the roll end outwards to the body, as plain numbers joined with +, e.g. "218+261+150". Only the stub / journal lengths, not the face length.
"construction" is "Flange, bolted" if the drawing shows flanges or bolts joining the end to the shell, or "Hub (gudgeon / plate), shrink-fitted" if it shows hubs, gudgeons or end plates shrink-fitted.
"roll_material" is "Cast iron" or "Steel" only if the drawing says so (grey iron, cast iron, GG..., M.S., steel).
"sleeve" is the sleeve (adapter / withdrawal sleeve, or spacer sleeve) fitted with the bearing, if the drawing shows one: its designation or size as printed (e.g. "H 2312"), or "Yes" if it is shown without a number; null when none is shown.
"unsure" lists the key names in that entry you read but are not confident about (blurry, ambiguous, or you had to interpret).
"notes" is one short sentence about anything important (what the part is, material, units converted, coating, tolerance, balancing, special instruction).`;

export async function readDrawing(p: string): Promise<DrawingRead> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) throw new Error("The drawing reader is not set up (no API key).");
  const file = safeAttachmentPath(p);
  if (!file || !fs.existsSync(file)) throw new Error("Drawing file not found.");
  const buf = fs.readFileSync(file);
  if (buf.length > 20 * 1024 * 1024) throw new Error("The drawing is too large to read (over 20 MB).");
  // trust the file's own first bytes, not its name: a ".png" that is really a JPEG is common in mail
  const kind = buf.subarray(0, 4).toString("latin1") === "%PDF" ? "pdf" : buf[0] === 0x89 && buf[1] === 0x50 ? "png" : buf[0] === 0xff && buf[1] === 0xd8 ? "jpeg" : buf.subarray(0, 3).toString("latin1") === "GIF" ? "gif" : buf.subarray(8, 12).toString("latin1") === "WEBP" ? "webp" : null;
  // the reader refuses pictures over 8000 pixels on a side or about 5 MB: a large scan is made smaller first, keeping it sharp enough to read dimensions
  let bytes = buf, mediaKind = kind;
  if (kind && kind !== "pdf") {
    try {
      const sharp = (await import("sharp")).default;
      const m = await sharp(buf).metadata();
      if ((m.width ?? 0) > 6000 || (m.height ?? 0) > 6000 || buf.length > 4.5 * 1024 * 1024) {
        for (const q of [90, 80, 70, 60]) {
          bytes = await sharp(buf).rotate().resize({ width: 4000, height: 4000, fit: "inside", withoutEnlargement: true }).jpeg({ quality: q }).toBuffer();
          mediaKind = "jpeg";
          if (bytes.length < 4.5 * 1024 * 1024) break;
        }
      }
    } catch { /* if it cannot be resized the original goes and the reader says what is wrong */ }
  }
  const data = bytes.toString("base64");
  const block = kind === "pdf"
    ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
    : kind
      ? { type: "image", source: { type: "base64", media_type: `image/${mediaKind}`, data } }
      : null;
  if (!block) throw new Error("Only PDF and image drawings can be read.");

  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: 6000, messages: [{ role: "user", content: [block, { type: "text", text: PROMPT }] }] }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!r.ok) throw new Error(`The drawing reader failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
  const j = (await r.json()) as { stop_reason?: string; content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number } };
  const text = (j.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
  const a = text.indexOf("{");
  if (a < 0) throw new Error(`The drawing reader did not return details (${(j as { stop_reason?: string }).stop_reason ?? "?"}): ${text.slice(0, 160)}`);
  // the first complete JSON object only: the reader sometimes adds a note, or a second object, after it
  let depth = 0, end = -1, inStr = false, esc = false;
  for (let i = a; i < text.length; i++) {
    const ch = text[i];
    if (inStr) { if (esc) esc = false; else if (ch === "\\") esc = true; else if (ch === "\"") inStr = false; continue; }
    if (ch === "\"") inStr = true; else if (ch === "{") depth++; else if (ch === "}" && --depth === 0) { end = i; break; }
  }
  if (end < 0) throw new Error("The drawing reader's answer was cut off. Press Read again.");
  const o = JSON.parse(text.slice(a, end + 1)) as Record<string, unknown>;

  const one = (r: Record<string, unknown>): DrawingRoll => {
    const values: DrawingRoll["values"] = {};
    for (const k of KEYS) {
      const v = r[k];
      if (v === null || v === undefined || v === "") continue;
      values[k === "quantity" ? "qty" : k === "roller_type" ? "roll_type" : k] = typeof v === "number" ? v : String(v);
    }
    const unsure = (Array.isArray(r.unsure) ? r.unsure : []).map((x) => (x === "quantity" ? "qty" : x === "roller_type" ? "roll_type" : String(x)));
    // the overall length is never printed: it is the face plus the journal steps on both sides, worked out here so it never depends on the reader's arithmetic
    const steps = String(values.journal_lens ?? "").match(/\d+(?:\.\d+)?/g)?.map(Number) ?? [];
    if (steps.length && Number(values.fl) > 0) {
      values.oal = Number(values.fl) + 2 * steps.reduce((a, b) => a + b, 0);
      const i = unsure.indexOf("oal"); if (i >= 0) unsure.splice(i, 1);
    }
    return { values, unsure };
  };
  const list = Array.isArray(o.rolls) && o.rolls.length ? (o.rolls as Record<string, unknown>[]).map(one) : [one(o)];
  // the title block of a PDF is real text ("M.G. TOUCH ROLL FOR PM-3"): when the reader gave only part of it, the printed title wins, so a prefix like M.G. is never lost
  if (kind === "pdf") {
    try {
      const { extractText } = await import("./ingest/extract");
      const lines = (await extractText("d.pdf", "application/pdf", buf)).split("\n").map((l) => l.trim());
      const toks = (x: string) => x.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
      for (const roll of list.slice(0, 1)) {
        const got = String(roll.values.roll_type ?? "");
        const gw = toks(got);
        const title = lines.map((l) => l.replace(/\s+FOR\s+.*$/i, "").replace(/\s*\([^)]*\)\s*$/, "").trim())
          .find((l) => /\bROLL(S|ER)?\b/i.test(l) && l.length < 60 && l === l.toUpperCase() && gw.length > 0 && gw.every((w) => toks(l).includes(w)) && toks(l).length > gw.length);
        if (title) roll.values.roll_type = title.split(/\s+/).map((w) => (/\./.test(w) ? w : w[0] + w.slice(1).toLowerCase())).join(" ");
      }
    } catch { /* no text layer: the reader's own wording stands */ }
  }
  return { values: list[0].values, unsure: list[0].unsure, notes: typeof o.notes === "string" ? o.notes : null, rolls: list, usage: { input: j.usage?.input_tokens ?? 0, output: j.usage?.output_tokens ?? 0 } };
}

const inflight = new Map<string, Promise<DrawingRead>>();
const hasValues = (r: unknown) => !!(r as { rolls?: { values?: Record<string, unknown> }[] } | undefined)?.rolls?.some((x) => Object.keys(x.values ?? {}).length > 0);

/** A drawing is read once: the answer is remembered, and callers asking at the same moment share one reading. */
export async function readDrawingShared(p: string, fresh = false): Promise<DrawingRead & { cached?: boolean }> {
  if (!fresh) {
    const hit = await one<{ result: DrawingRead }>("SELECT result FROM drawing_reads WHERE path=$1", [p]).catch(() => undefined);
    if (hit && hasValues(hit.result)) return { ...hit.result, cached: true };
  }
  let pr = inflight.get(p);
  if (!pr) {
    pr = (async () => {
      const res = await readDrawing(p).catch(() => readDrawing(p)); // one more try when the first reading fails
      await run("INSERT INTO drawing_reads (path, result) VALUES ($1,$2) ON CONFLICT (path) DO UPDATE SET result=$2, read_at=now()", [p, JSON.stringify(res)]).catch(() => undefined);
      return res;
    })().finally(() => inflight.delete(p));
    inflight.set(p, pr);
  }
  return pr;
}
