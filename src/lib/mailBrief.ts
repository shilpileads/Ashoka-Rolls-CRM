// A short briefing for a mail that looks like an enquiry: what it is, what the drawings show, whether we do it, what is missing, what to do next.
// Built from the mail, the drawings (read once and remembered), our own capability profile and what our records already hold on similar jobs.
import fs from "node:fs";
import { one, query, run } from "./db";
import { companyProfile } from "./profile";
import { readDrawingShared } from "./drawingRead";
import { readMailCached } from "./textRead";

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";

export interface MailBrief {
  what_it_is: string;
  drawings: string[];
  do_we: { verdict: "yes" | "partly" | "ask" | "no"; why: string; ask_who: string | null };
  missing: string[];
  next: string[];
  reply: string | null;
  precedents: string[];
  _v: number;
}

const isDrawing = (name: string, bytes: number) => /[.](pdf|png|jpe?g|tiff?)$/i.test(name) && bytes > 20_000 && !/^image\d*[.]/i.test(name) && !/logo|signature/i.test(name);

export async function cachedBrief(mid: string): Promise<MailBrief | null> {
  const hit = await one<{ brief: MailBrief | null }>("SELECT brief FROM mail_reads WHERE gmail_msg_id=$1", [mid]).catch(() => undefined);
  return hit?.brief && hit.brief._v === 1 ? hit.brief : null;
}

export async function mailBrief(mid: string, fresh = false): Promise<MailBrief | null> {
  const key = process.env.ANTHROPIC_API_KEY?.trim();
  if (!key) return null;
  await run("ALTER TABLE mail_reads ADD COLUMN IF NOT EXISTS brief jsonb").catch(() => undefined);
  if (!fresh) {
    const hit = await one<{ brief: MailBrief | null }>("SELECT brief FROM mail_reads WHERE gmail_msg_id=$1", [mid]).catch(() => undefined);
    if (hit?.brief && hit.brief._v === 1) return hit.brief;
  }
  const m = await one<{ subject: string | null; body_text: string | null; from_addr: string | null; from_name: string | null; thread_id: string | null }>("SELECT subject, body_text, from_addr, from_name, thread_id FROM emails WHERE gmail_msg_id=$1", [mid]);
  if (!m) return null;
  const atts = await query<{ filename: string; saved_path: string | null }>("SELECT a.filename, a.saved_path FROM email_attachments a WHERE a.email_key=$1 OR a.email_key IN (SELECT t.gmail_msg_id FROM emails t WHERE t.thread_id=$2 AND $2 IS NOT NULL) ORDER BY a.id", [mid, m.thread_id]);
  const files = atts.filter((a) => a.saved_path && fs.existsSync(a.saved_path) && isDrawing(a.filename, fs.statSync(a.saved_path).size)).slice(0, 6);

  // the drawings, read once (shared with the enquiry form so nothing is paid for twice)
  const drawingFacts: string[] = [];
  const kw = new Set<string>();
  for (const f of files) {
    try {
      const d = await readDrawingShared(f.saved_path!);
      const items = (d.rolls?.length ? d.rolls : [{ values: d.values, unsure: d.unsure }]).map((r) => JSON.stringify(r.values));
      drawingFacts.push(`${f.filename}: ${items.join(" | ")}${d.notes ? ` NOTE: ${d.notes}` : ""}`);
      for (const r of d.rolls ?? []) { const t = String(r.values?.roll_type ?? "").trim(); if (t) kw.add(t); }
    } catch (e) { drawingFacts.push(`${f.filename}: could not be read (${String((e as Error).message).slice(0, 80)})`); }
  }
  const read = await readMailCached(mid, m.subject ?? "", m.body_text ?? "", atts.map((a) => a.filename), { name: m.from_name, email: m.from_addr });
  for (const r of read?.rolls ?? []) if (r.roll_type) kw.add(r.roll_type);
  for (const k of ["transfer roll", "felt roll", "bearing housing"]) if (new RegExp(k.split(" ")[0], "i").test(`${m.subject} ${m.body_text}`)) kw.add(k);

  // what our own records already hold on similar jobs
  const precedents: string[] = [];
  for (const k of [...kw].slice(0, 5)) {
    const like = `%${k.replace(/%/g, "")}%`;
    const rolls = await query<{ enquiry_no: string; d: string; name: string; roll_type: string; qty: number }>(
      "SELECT e.enquiry_no, e.enquiry_date::text AS d, c.name, r.roll_type, r.qty FROM enquiry_rolls r JOIN enquiries e ON e.id=r.enquiry_id JOIN clients c ON c.id=e.client_id WHERE r.roll_type ILIKE $1 AND e.duplicate_of IS NULL ORDER BY e.enquiry_date DESC LIMIT 3", [like]);
    for (const r of rolls) precedents.push(`Enquiry ${r.enquiry_no} (${r.d}) from ${r.name}: ${r.qty} x ${r.roll_type}`);
    const lines = await query<{ quote_no: string; d: string; name: string; description: string; unit_price: number }>(
      "SELECT q.quote_no, q.quote_date::text AS d, c.name, l.description, l.unit_price::float8 AS unit_price FROM quote_lines l JOIN quotes q ON q.id=l.quote_id JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id WHERE l.description ILIKE $1 AND NOT q.is_test ORDER BY q.quote_date DESC LIMIT 3", [like]);
    for (const l of lines) precedents.push(`Quoted ${l.quote_no} (${l.d}) to ${l.name}: ${l.description.replace(/\s+/g, " ").slice(0, 110)} at Rs ${Math.round(l.unit_price).toLocaleString("en-IN")}`);
  }
  const uniq = [...new Set(precedents)].slice(0, 12);

  const prompt = `You are the senior sales engineer at Ashoka Rolls LLP, briefing the sales manager on an incoming mail. Use ONLY the company profile, our records and the mail below. If the profile does not settle whether we do something, say so and say who to ask (Mohit or Manoj): never guess.

COMPANY PROFILE:
${companyProfile().slice(0, 9000)}

OUR RECORDS ON SIMILAR JOBS:
${uniq.join("\n") || "(none found)"}

MAIL FROM ${m.from_name ?? ""} <${m.from_addr ?? ""}>
SUBJECT: ${m.subject ?? ""}
${(m.body_text ?? "").slice(0, 4500)}

ATTACHMENTS: ${atts.map((a) => a.filename).join(", ") || "none"}
WHAT EACH DRAWING SHOWS (read by our drawing reader; sizes already in mm):
${drawingFacts.join("\n") || "(no drawings)"}

Reply with ONE JSON object only:
{"what_it_is":"2-3 plain sentences: who is asking, for what machine or industry, what they want quoted",
 "drawings":["one line per drawing: number, what the part is (translated to English), material, key sizes"],
 "do_we":{"verdict":"yes"|"partly"|"ask"|"no","why":"one or two sentences using the profile and our records","ask_who":"Mohit"|"Manoj"|null},
 "missing":["each thing we still need before we can quote, as a short phrase"],
 "next":["short next steps, most important first"],
 "reply":"a short polite email from Ashoka Rolls to the sender asking for exactly the missing items (omit anything already given), signed 'Ashoka Rolls LLP, Marketing'; null if nothing is missing or the mail is not for us"}
Be concrete and short. Names and numbers must come from the mail or the drawings.`;

  const attempt = async (): Promise<MailBrief> => {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 6000, messages: [{ role: "user", content: prompt + "\nWrite valid JSON: escape double quotes inside strings and write line breaks inside strings as \\n. No text outside the JSON." }] }), signal: AbortSignal.timeout(120_000),
    });
    if (!r.ok) throw new Error(`The AI service answered ${r.status}.`);
    const j = (await r.json()) as { content?: { text?: string }[]; stop_reason?: string };
    const t = (j.content ?? []).map((c) => c.text ?? "").join("");
    return JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1)) as MailBrief;
  };
  let o: MailBrief;
  try { o = await attempt(); } catch (e) {
    if (/AI service/.test(String((e as Error).message))) throw e;
    console.error("mailBrief: bad JSON, retrying", String((e as Error).message));
    o = await attempt();
  }
  o.precedents = uniq; o._v = 1; o.drawings = Array.isArray(o.drawings) ? o.drawings : []; o.missing = Array.isArray(o.missing) ? o.missing : []; o.next = Array.isArray(o.next) ? o.next : [];
  await run("INSERT INTO mail_reads (gmail_msg_id, result, brief) VALUES ($1,'{}'::jsonb,$2) ON CONFLICT (gmail_msg_id) DO UPDATE SET brief=$2", [mid, JSON.stringify(o)]).catch(() => undefined);
  return o;
}
