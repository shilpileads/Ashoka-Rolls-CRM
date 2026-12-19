// Reads what a client wrote (an email, a WhatsApp message, notes from a call) into roll lines, with Claude.
// It is told Ashoka's own roller names and coatings so it answers in those words. Everything it returns is a suggestion.
import { one, query, run } from "./db";
import { rollsFromTable } from "./rollTable";

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";
export const textReadConfigured = () => !!process.env.ANTHROPIC_API_KEY?.trim();

export interface TextRead {
  company: string | null; contact_name: string | null; contact_email: string | null; contact_phone: string | null; client_ref: string | null;
  city?: string | null; state?: string | null; sales_manager?: string | null; date?: string | null; source?: string | null;
  work: "new_roll" | "jobwork"; kind: string | null;
  terms?: { delivery?: string | null; payment?: string | null; validity?: string | null } | null;
  rolls: { roll_type: string | null; coating: string | null; qty: number; dia: number | null; fl: number | null; oal?: number | null; other_spec: string | null; drawing_no: string | null;
    rate_sqcm?: number | null; price_each?: number | null; dyn_balancing?: string | null; coating_thickness?: string | null; hardness?: string | null; camber?: string | null;
    bearing_no?: string | null; bearing_centre?: number | null; shaft_od?: number | null; shaft_len?: number | null; shell_od?: number | null; shell_thk?: number | null; shell_material?: string | null; shaft_material?: string | null }[];
}

export async function readText(text: string, images: { media: string; data: string }[] = []): Promise<TextRead | null> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key || (text.trim().length < 15 && !images.length)) return null;
  const rc = await query<{ roll_type: string | null; coating: string | null }>("SELECT roll_type, coating FROM rate_card WHERE roll_type IS NOT NULL");
  const rollers = [...new Set(rc.map((r) => (r.roll_type ?? "").trim()).filter(Boolean))].slice(0, 120);
  const coatings = [...new Set(rc.map((r) => (r.coating ?? "").trim()).filter((c) => c && c !== "NA"))].slice(0, 40);
  const prompt = `Ashoka Rolls LLP makes, recoats, grinds and repairs industrial rolls. Read the client's message below and extract the request.
Reply with ONE JSON object only, no other text:
{"company":string|null,"city":string|null,"state":string|null,"contact_name":string|null,"contact_email":string|null,"contact_phone":string|null,"client_ref":string|null,
 "sales_manager":string|null,"date":"YYYY-MM-DD"|null,"source":"Email"|"Verbal"|"WhatsApp"|"Phone call"|"Visit"|null,
 "terms":{"delivery":string|null,"payment":string|null,"validity":string|null},
 "work":"new_roll"|"jobwork","kind":"Recoating"|"Grinding"|"Repair"|"Recoating + Grinding"|"Recoating + Repair"|"Grinding + Repair"|null,
 "rolls":[{"roll_type":string|null,"coating":string|null,"qty":number,"dia":number|null,"fl":number|null,"rate_sqcm":number|null,"price_each":number|null,"dyn_balancing":string|null,"coating_thickness":string|null,"hardness":string|null,"camber":string|null,"other_spec":string|null,"drawing_no":string|null,"bearing_no":string|null,"bearing_centre":number|null,"shaft_od":number|null,"shaft_len":number|null,"shell_od":number|null,"shell_thk":number|null,"shell_material":string|null,"shaft_material":string|null}]}
Today is ${new Date().toISOString().slice(0, 10)}.
Rules:
- "company" is the company NAME only. A town written next to it ("Ballarpur Industries Ltd - Yamunanagar") is NOT part of the name: put the town in "city" (and its state in "state", e.g. Yamunanagar -> Haryana). Keep prefixes that are part of the name ("BILT-Ballarpur Industries Ltd").
- "sales_manager" is our sales manager if the message names one ("sales manager is PR Sinha"), as written. "date" is the day the enquiry came ("came on 19th october" -> that date this year), else null. "source": how it reached us if said (told verbally -> "Verbal"), else null. one entry in "rolls" for each different roll mentioned, with its own quantity and size. Sizes are millimetres; "260 x 3150" means dia 260 and face length 3150.
- "rate_sqcm": the rate in rupees per square cm if one is written ("rate 10 per sq cm", "Rs 10/sq cm", "rate: 12"); "price_each": a price for one roll if one is written ("Rs 1,98,000 each"); numbers only, null if not written. Never calculate one from the other.
- "dyn_balancing": the dynamic balancing requirement WITHOUT repeating the words "dynamic balancing" ("800 RPM", "as required", "G6.3 at 600 RPM"); keep the figure; null if not mentioned. "coating_thickness": the rubber / coating thickness as written ("20 mm"); "hardness": e.g. "65 Shore A"; "camber": crown/camber if stated. "other_spec": only what none of the other keys hold (drilling, grooving, finish, tolerances, delivery wishes), one line.
- "bearing_no": the bearing number as written ("23248K", "6218"); null if the message says it is to be suggested / decided by us or does not give one. "bearing_centre": the distance between the bearing centres in mm ("bearing center 4500" -> 4500). "shaft_od" / "shaft_len": shaft diameter and shaft length in mm; "shell_od" / "shell_thk": pipe / shell OD and wall thickness in mm; "shell_material" / "shaft_material": only if a material is written ("MS", "cast iron", "EN8"). Numbers only for the number fields; null when not written, never calculated.
- "city" is also the place written as "location - Palampur" or "at Palampur" or a town on its own line under the company name; "state" is that town's state.
- "terms": only what the message itself says about delivery time ("delivery in 20 days", "urgent, within a week"), payment ("100% advance", "30 days credit", "against PI") and how long the offer should stay valid; written in short plain words, null when not mentioned. Never invent them.
"work" is "new_roll" when they want new rolls made, otherwise "jobwork". "client_ref" is the client's own enquiry / RFQ / PR number if one is written.
Use these exact names for "roll_type" ONLY when the client's own words already contain every word of that name: ${rollers.join("; ")}. Never add words the client did not write (Press, Top, Bottom, Couch...): "BDR roll" stays "BDR Roll" and "touch roll" stays "Touch Roll", they are not press rolls. Otherwise keep the client's own wording, in Title Case, without quantities.
- ONE entry in "rolls" for each KIND of roller. A quantity ("2 nos", "2no.s", "two rolls", "qty 2") is that entry's "qty", never two entries. The machines or places they are for ("for PM-1 and PM-4", "one for each machine", "for the dryer section") only say where the rolls are used: they never make separate entries. Make separate entries only when the client lists different rollers (a different name, size or job).
"coating" is the coating or rubber the client names, written as the client wrote it. Our coatings are: ${coatings.join("; ")}. Use null for anything not stated; never guess sizes.

MESSAGE:
${text.slice(0, 12000)}${images.length ? `\n\n(The client's message is also in the ${images.length} attached image${images.length > 1 ? "s" : ""}: a WhatsApp screenshot or a photo. Read the text in ${images.length > 1 ? "them" : "it"} and treat it exactly like the typed message above. An image that is only a technical drawing with no message is read separately: ignore it here.)` : ""}`;
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, thinking: { type: /haiku/i.test(String(MODEL)) ? "disabled" : "between_tools" }, max_tokens: 8000, messages: [{ role: "user", content: images.length ? [{ type: "text", text: prompt }, ...images.map((im) => ({ type: "image", source: { type: "base64", media_type: im.media, data: im.data } }))] : prompt }] }), signal: AbortSignal.timeout(60_000),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { content?: { text?: string }[] };
    const t = (j.content ?? []).map((c) => c.text ?? "").join("");
    const o = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)) as TextRead;
    if (!Array.isArray(o.rolls)) o.rolls = [];
    o.rolls = o.rolls.map((x) => ({ ...x, qty: Math.max(1, Math.round(Number(x.qty) || 1)) }));
    return o;
  } catch { return null; }
}

export interface MailRead extends TextRead {
  contact_designation: string | null; country?: string | null; street?: string | null; industry?: string | null;
  fit?: { verdict: "yes" | "maybe" | "no"; why: string } | null;
  attachments: { file: string; roll_type: string | null; belongs_to?: number | null }[];
  _v?: number;
}

/** Reads a whole mail the way a person would: who it is from (company, person, phone), what kind of work, and which roller each attached drawing is, from its file name. Suggestions only. */
async function readMailOnce(subject: string, body: string, files: string[], sender?: { name?: string | null; email?: string | null }): Promise<MailRead | null> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return null;
  const rc = await query<{ roll_type: string | null; coating: string | null }>("SELECT roll_type, coating FROM rate_card WHERE roll_type IS NOT NULL");
  const rollers = [...new Set(rc.map((r) => (r.roll_type ?? "").trim()).filter(Boolean))].slice(0, 120);
  const prompt = `Ashoka Rolls LLP (Ghaziabad and Ahmedabad, India) makes new rolls, recoats (rubber, polyurethane, ceramic), grinds, balances and repairs industrial rolls, mainly for paper mills, and also makes some related parts such as bearing housings, shafts and journals. Read this mail sent to Ashoka like an experienced sales manager and extract the enquiry.
Reply with ONE JSON object only, no other text:
{"company":string|null,"street":string|null,"city":string|null,"state":string|null,"country":string|null,"industry":string|null,
 "contact_name":string|null,"contact_designation":string|null,"contact_email":string|null,"contact_phone":string|null,"client_ref":string|null,
 "fit":{"verdict":"yes"|"maybe"|"no","why":string},
 "work":"new_roll"|"jobwork","kind":"Recoating"|"Grinding"|"Repair"|"Recoating + Grinding"|"Recoating + Repair"|"Grinding + Repair"|null,
 "rolls":[{"roll_type":string|null,"coating":string|null,"qty":number,"dia":number|null,"fl":number|null,"oal":number|null,"other_spec":string|null,"drawing_no":string|null}],
 "attachments":[{"file":string,"roll_type":string|null,"belongs_to":number|null}]}
Rules:
- "company" is the SENDER's company, from the signature or letterhead (never Ashoka). If the mail does not write it (the signature may be an image), take it from the sender's email domain: oscar@smurfitwestrock.co -> "Smurfit Westrock", info@peerpapermachines.com -> "Peer Paper Machines". Give your best name; never null when the sender has a company email domain.
- "street": the street / plant address lines from the signature (for example "8th Km. Dehradun Road, Kailashpur"), WITHOUT the company name, town, state, pin code or phone; null if there is none.
- "city", "state", "country": where the company or plant is, only if the mail, signature or email domain makes it reasonably clear (a .co address is Colombia, .in is India). "industry": one of Paper, Packaging, Board, Tissue, Textile, Steel, Printing, Plastics, Rubber, Machinery maker, Trading, Other, or null.
- "contact_*" is the person who signed it: name, job title (a short job title only, never a sentence), mobile or phone, email (the sender's address if none is written).
- "fit": is this a real enquiry that Ashoka can quote? "yes" for rolls, recoating, grinding, repair or related parts; "maybe" if it is partly outside what Ashoka makes or unclear (say what); "no" for sales pitches, newsletters and unrelated goods. "why" is one plain sentence naming what they want and the industry.
- "work" is "new_roll" when they ask for new rolls or parts to be made or quoted, otherwise "jobwork".
- "rolls[].other_spec" holds every OTHER detail the client wrote about that roll that has no field of its own (shell thickness, rubber to be recommended by us, hardness wanted, balancing, drilling, installation point, anything special), as short labelled lines separated by a newline, like "Shell thickness: approx. 22 mm". Never repeat the diameter, face length, overall length, quantity, drawing number or coating there. null if there is nothing else.
- "rolls[].oal" is the TOTAL / OVERALL roll length in mm when the mail states it ("Total Roll Length: 6,050 mm"), never the face length; null if not written.
- "rolls": one entry for each separate thing they want quoted, with its own quantity. If the mail lists drawing numbers with quantities (4600490 - 1 EA, 4646830 - 2 EA), make ONE entry per drawing number with that quantity, "drawing_no" set, "roll_type" null (the drawing will say what the part is) and "other_spec" saying what it is for (the parent item written in the mail, e.g. "for Beloit Type B Transfer Roll, item 7202650, class M4"). If the text itself names a roll with its own quantity and size and no per-drawing list, one entry for it. If the text says quantities or sizes are in the drawings, leave "rolls" empty.
- "attachments": one entry for EACH attached file listed below, with its exact file name. "roll_type" = the roller that file name says, using these exact names ONLY when the file name already contains every word of that name (never add Press, Top or Bottom that it does not say): ${rollers.join("; ")}; null if the name does not say. "belongs_to" = the index (0, 1, 2 ...) of the entry in "rolls" this file is the drawing for, matched by drawing number in the file name; null for logos, signature pictures and files that are not drawings.
SENDER: ${sender?.name ?? ""} <${sender?.email ?? ""}>
SUBJECT: ${subject}
ATTACHMENTS: ${files.join(" | ") || "(none)"}
MAIL:
${body.slice(0, 12000)}`;
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, thinking: { type: /haiku/i.test(String(MODEL)) ? "disabled" : "between_tools" }, max_tokens: 8000, messages: [{ role: "user", content: prompt }] }), signal: AbortSignal.timeout(60_000),
    });
    if (!r.ok) { console.error("[readMail] AI answered", r.status, (await r.text()).slice(0, 200)); return null; }
    const j = (await r.json()) as { content?: { text?: string }[] };
    const t = (j.content ?? []).map((c) => c.text ?? "").join("");
    const o = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)) as MailRead;
    o.rolls = (Array.isArray(o.rolls) ? o.rolls : []).map((x) => ({ ...x, qty: Math.max(1, Math.round(Number(x.qty) || 1)) }));
    o.attachments = Array.isArray(o.attachments) ? o.attachments : [];
    o._v = 6;
    return o;
  } catch (e) { console.error("[readMail] failed", String(e).slice(0, 200)); return null; }
}

const FREE_MAIL = /(gmail|yahoo|rediff|outlook|hotmail|live|aol|icloud|proton)/i;

/** Reads the mail; tries once more if the answer is broken or has no company for a company email address. */
export async function readMail(subject: string, body: string, files: string[], sender?: { name?: string | null; email?: string | null }): Promise<MailRead | null> {
  const needCompany = !!sender?.email && !FREE_MAIL.test(sender.email.split("@")[1] ?? "");
  let last: MailRead | null = null;
  for (let i = 0; i < 2; i++) {
    const r = await readMailOnce(subject, body, files, sender);
    if (r) { last = r; if (!needCompany || (r.company && r.company.trim())) return r; }
  }
  return last;
}

/** The same mail always gives the same reading: the first answer is remembered (pass fresh to read it again). */
export async function readMailCached(mid: string, subject: string, body: string, files: string[], sender?: { name?: string | null; email?: string | null }, fresh = false): Promise<MailRead | null> {
  const r = await readCached(mid, subject, body, files, sender, fresh);
  if (!r) return r;
  // a roller table in the mail is taken row by row, exactly as written: it wins over the AI's summary of it
  const h = await one<{ h: string | null }>("SELECT body_html AS h FROM emails WHERE gmail_msg_id=$1", [mid]).catch(() => undefined);
  const table = rollsFromTable(h?.h);
  return table.length ? { ...r, rolls: table, attachments: r.attachments.map((a) => ({ ...a, belongs_to: null })) } : r;
}

async function readCached(mid: string, subject: string, body: string, files: string[], sender: { name?: string | null; email?: string | null } | undefined, fresh: boolean): Promise<MailRead | null> {
  if (!fresh) {
    const hit = await one<{ result: MailRead }>("SELECT result FROM mail_reads WHERE gmail_msg_id=$1", [mid]).catch(() => undefined);
    if (hit && hit.result?._v === 6) return hit.result;
  }
  const r = await readMail(subject, body, files, sender);
  if (r) await run("INSERT INTO mail_reads (gmail_msg_id, result) VALUES ($1,$2) ON CONFLICT (gmail_msg_id) DO UPDATE SET result=$2, read_at=now()", [mid, JSON.stringify(r)]).catch(() => undefined);
  return r;
}
