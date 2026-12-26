import { createHash } from "node:crypto";
import { one, query, run } from "@/lib/db";
import { stripQuoted } from "@/lib/mailText";

/** What the client asked for, as a few short plain bullets for the MD (no client contact details). Read by AI from every mail of the enquiry and its roll lines,
 *  kept in enquiry_brief, and read again only when the mails or the rolls change. Without AI (or if it fails) the bullets come from the roll fields. */
type Roll = { roll_type: string | null; qty: number | null; dia: number | null; fl: number | null; coating: string | null; hardness: string | null; coating_thickness: string | null;
  shaft_material: string | null; bearing_no: string | null; dyn_balancing: string | null; drawing_no: string | null; other_spec: string | null };

const MODEL = () => process.env.ANTHROPIC_MODEL?.trim() || "claude-sonnet-5-5";

function plainBullets(rolls: Roll[], notes: string): string[] {
  const out: string[] = [];
  rolls.forEach((r, i) => {
    const head = [r.qty ? `${r.qty} nos` : "", r.roll_type ?? ""].filter(Boolean).join(" ") + (r.drawing_no ? ` (drawing ${r.drawing_no})` : "");
    if (head) out.push((rolls.length > 1 ? `Roll ${i + 1}: ` : "") + head);
    if (r.dia && r.fl) out.push(`Size: ${r.dia} dia x ${r.fl} mm face length`);
    const rubber = [r.coating, r.hardness, r.coating_thickness].filter(Boolean).join(", ");
    if (rubber) out.push(`Coating: ${rubber}`);
    if (r.shaft_material) out.push(`Shaft / journals: ${r.shaft_material}`);
    if (r.bearing_no) out.push(`Bearing: ${r.bearing_no}`);
    if (r.dyn_balancing) out.push(`Dynamic balancing: ${r.dyn_balancing}`);
  });
  for (const t of notes.split(/\n+/).map((x) => x.replace(/^[\s\-•*]+/, "").trim()).filter(Boolean)) out.push(t);
  return out;
}

export async function getBrief(enquiryId: number): Promise<string[]> {
  const rolls = await query<Roll>("SELECT roll_type, qty, dia, fl, coating, hardness, coating_thickness, shaft_material, bearing_no, dyn_balancing, drawing_no, other_spec FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no, id", [enquiryId]).catch(() => []);
  const notes = (await one<{ d: string | null }>("SELECT details_asked AS d FROM enquiries WHERE id=$1", [enquiryId]).catch(() => null))?.d ?? "";
  const fallback = plainBullets(rolls, notes);
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return fallback;
  const mails = await query<{ id: string; sent_at: string; subject: string | null; body_text: string | null }>(
    "SELECT gmail_msg_id AS id, sent_at::text, subject, body_text FROM emails WHERE enquiry_id=$1 AND direction='in' ORDER BY sent_at ASC LIMIT 8", [enquiryId]).catch(() => []);
  const files = await query<{ filename: string }>(
    "SELECT DISTINCT a.filename FROM email_attachments a JOIN emails m ON m.gmail_msg_id=a.email_key WHERE m.enquiry_id=$1 AND a.filename ~* '[.](pdf|png|jpe?g|docx?|xlsx?)$' AND a.filename !~* '(logo|signature|banner|footer|facebook|linkedin|twitter|instagram|youtube)' LIMIT 12", [enquiryId]).catch(() => []);
  const mailText = mails.map((m) => `--- Mail ${m.sent_at.slice(0, 16)} | ${m.subject ?? ""}\n${stripQuoted(m.body_text).slice(0, 3500)}`).join("\n\n");
  const input = JSON.stringify({ mailText, rolls, notes, files: files.map((f) => f.filename) });
  const hash = createHash("md5").update(input + "v1").digest("hex");
  await run("CREATE TABLE IF NOT EXISTS enquiry_brief (enquiry_id int PRIMARY KEY, bullets jsonb NOT NULL, src_hash text NOT NULL, made_at timestamptz DEFAULT now())").catch(() => undefined);
  const hit = await one<{ bullets: string[]; src_hash: string }>("SELECT bullets, src_hash FROM enquiry_brief WHERE enquiry_id=$1", [enquiryId]).catch(() => null);
  if (hit && hit.src_hash === hash && Array.isArray(hit.bullets) && hit.bullets.length) return hit.bullets;
  if (!mailText.trim() && !rolls.length) return fallback;
  try {
    const prompt = `You are helping the sales team of Ashoka Rolls LLP (industrial rollers: new rolls and jobwork) show their MD what a client asked for. Below are all the client's mails of one enquiry (oldest first), the roll lines already read from them, and the names of the files the client attached.\n\n` +
      `MAILS:\n${mailText}\n\nROLL LINES READ:\n${JSON.stringify(rolls)}\n\nNOTES ON FILE:\n${notes || "none"}\n\nATTACHED FILES: ${files.map((f) => f.filename).join(", ") || "none"}\n\n` +
      `Write what the client wants as 4 to 9 SHORT bullets (each under 16 words), in this order: the main item(s) with quantity and size; coating / material / hardness / thickness; shafts, bearings, balancing and any other technical must-haves; anything else the client also asks us to supply or quote (for example a bearing housing, a coupling, spares); the commercial asks (price, delivery, terms). Use the latest mail where mails disagree. ` +
      `Do NOT include: any person's name, phone number, email or address; the client's company name; remarks about earlier or ignored attachments or about forgotten files; greetings; anything not asked. Keep numbers and units exactly as written. Reply with ONE JSON object only: {"bullets":["..."]}`;
    const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" }, signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({ model: MODEL(), max_tokens: 1200, messages: [{ role: "user", content: prompt }] }) });
    if (!r.ok) return fallback;
    const j = (await r.json()) as { content?: { type: string; text?: string }[] };
    const text = (j.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
    const o = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)) as { bullets?: unknown };
    const bullets = (Array.isArray(o.bullets) ? o.bullets : []).map((x) => String(x ?? "").replace(/^[\s\-•*]+/, "").trim()).filter(Boolean).slice(0, 10);
    if (!bullets.length) return fallback;
    await run("INSERT INTO enquiry_brief (enquiry_id, bullets, src_hash) VALUES ($1::int,$2::jsonb,$3::text) ON CONFLICT (enquiry_id) DO UPDATE SET bullets=EXCLUDED.bullets, src_hash=EXCLUDED.src_hash, made_at=now()", [enquiryId, JSON.stringify(bullets), hash]).catch(() => undefined);
    return bullets;
  } catch { return fallback; }
}
