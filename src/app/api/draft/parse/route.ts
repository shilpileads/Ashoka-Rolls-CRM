import { parseMail } from "@/lib/rollParse";
import { refLabel } from "@/lib/clientRef";
import { docHref } from "@/lib/files";
import fs from "node:fs";
import path from "node:path";
import { safeAttachmentPath } from "@/lib/files";
import { readText, textReadConfigured } from "@/lib/textRead";
import { readDrawingShared } from "@/lib/drawingRead";
import { drawnRollerName } from "@/lib/rollerName";

export const dynamic = "force-dynamic";
const COMPANY_LINE = /\b(pvt|private|ltd|limited|llp|industries|mills?|papers?|boards?|packaging|enterprises?|corporation|corp|company|traders|engineering|works|steel|exports?|polymers|textiles?|group)\b/i;

/** Adds what the drawing says to a roll line: every box still empty is filled, and the name becomes the drawing's name plus the code from the message ("M.G. Touch BDR Roll"). */
async function enrich(roll: Record<string, unknown>, path?: string): Promise<Record<string, unknown>> {
  if (!path || !/\.(pdf|png|jpe?g)$/i.test(path)) return roll;
  try {
    const d = await readDrawingShared(path);
    const v = d.rolls?.[0]?.values ?? d.values ?? {};
    const out = { ...roll };
    for (const [k, val] of Object.entries(v)) {
      if (k === "qty" || val === null || val === undefined || val === "") continue;
      if (k === "roll_type") { out.roll_type = drawnRollerName(String(val), String(roll.roll_type ?? "")); continue; }
      if (out[k] === null || out[k] === undefined || out[k] === "") out[k] = val;
    }
    return out;
  } catch { return roll; }
}

/** POST { text, files:[{name,path}] } -> the same reading the mail draft does: roll lines, kind of work, company guess. A suggestion only. */
export async function POST(req: Request) {
  const { text = "", subject = "", files = [] } = (await req.json().catch(() => ({}))) as { text?: string; subject?: string; files?: { name: string; path: string }[] };
  const subj = subject || text.split("\n").find((l) => l.trim()) || "";
  const parsed = parseMail(subj, text, files.map((f) => ({ filename: f.name })));
  const guess = text.replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 80)
    .find((l) => l.length > 5 && l.length < 70 && COMPANY_LINE.test(l) && !/@|www\.|http|^from:|^to:|^subject:|ashoka/i.test(l)) ?? "";
  const rolls = parsed.rolls.map((r) => {
    const att = r.drawing_file
      ? files.find((a) => a.name === r.drawing_file)
      : files.find((a) => r.drawing_no && a.name.replace(/[^a-z0-9]/gi, "").toLowerCase().includes(r.drawing_no.replace(/[^a-z0-9]/gi, "").toLowerCase()));
    return { roll_type: r.roll_type, coating: r.coating, qty: r.qty, dia: r.dia, fl: r.fl, other_spec: r.other_spec, drawing_no: r.drawing_no, field_status: r.notes ?? null, drawing_href: att ? docHref(att.path) : null };
  });
  // the AI reads free text far better than the fixed rules; its answer replaces the rule-based lines when it finds any
  let ai = null as Awaited<ReturnType<typeof readText>>;
  // a WhatsApp screenshot or a photo of a note is the message itself: the AI reads the picture as well as the typed text
  const imgs = files.filter((f) => /\.(png|jpe?g|webp)$/i.test(f.name)).slice(0, 4).flatMap((f) => {
    const p = safeAttachmentPath(f.path); if (!p || !fs.existsSync(p) || fs.statSync(p).size > 4.5 * 1024 * 1024) return [];
    const ext = path.extname(p).slice(1).toLowerCase();
    return [{ media: `image/${ext === "jpg" ? "jpeg" : ext}`, data: fs.readFileSync(p).toString("base64") }];
  });
  if (textReadConfigured() && (text.trim().length >= 15 || imgs.length)) ai = await readText(text, imgs);
  if (ai && ai.rolls.length) {
    const aiRolls0 = ai.rolls.map((r, i) => {
      const att = files[i] && /\.(pdf|png|jpe?g)$/i.test(files[i].name) ? files[i] : undefined;
      return { att, roll: { roll_type: r.roll_type, coating: r.coating, qty: r.qty, dia: r.dia, fl: r.fl, other_spec: r.other_spec, drawing_no: r.drawing_no, rate_sqcm: r.rate_sqcm ?? null, price_each: r.price_each ?? null, dyn_balancing: r.dyn_balancing ?? null, coating_thickness: r.coating_thickness ?? null, hardness: r.hardness ?? null, camber: r.camber ?? null, field_status: null, drawing_href: att ? docHref(att.path) : null } as Record<string, unknown> };
    });
    // the drawing is read here, so the sizes and the rest are already in the form when it opens (a drawing is read once and remembered)
    const aiRolls = await Promise.all(aiRolls0.map(({ att, roll }) => enrich(roll, att?.path)));
    return Response.json({ rolls: aiRolls, type: ai.work, kind: ai.kind ?? "", company: ai.company ?? guess, city: ai.city ?? null, state: ai.state ?? null, manager: ai.sales_manager ?? null, date: ai.date ?? null, source: ai.source ?? null, terms: ai.terms ?? null, clientRef: ai.client_ref ?? refLabel(subj) ?? "", fromDrawings: false, contact: { name: ai.contact_name, email: ai.contact_email, phone: ai.contact_phone }, by: "ai" });
  }
  // drawings the text never names still get a roll line each, so each can be read
  if (!rolls.length) {
    for (const f of files.filter((x) => /\.(pdf|png|jpe?g)$/i.test(x.name)).slice(0, 12)) {
      rolls.push({ roll_type: null, coating: null, qty: 1, dia: null, fl: null, other_spec: null, drawing_no: null, field_status: null, drawing_href: docHref(f.path) });
    }
  }
  const filled = await Promise.all(rolls.map((r) => enrich(r as Record<string, unknown>, files.find((f) => docHref(f.path) === (r as { drawing_href?: string | null }).drawing_href)?.path)));
  return Response.json({ rolls: filled, type: parsed.type, kind: parsed.work.join(" + "), company: guess, clientRef: refLabel(subj) ?? "", fromDrawings: !!parsed.fromDrawings });
}
