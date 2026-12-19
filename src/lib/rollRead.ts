import { one, query, run } from "./db";
import { parseMail } from "./rollParse";
import { FIELDS, statusOf } from "./rollSpec";
import { stripQuoted } from "./mailText";
import { joinKinds, rollsFromTable, type TableRoll } from "./rollTable";

/** A roller name the client used that is not on the rate card becomes a "client-given" option (shown in its own colour). */
export async function registerRoller(name: string) {
  const n = name.trim();
  if (!n) return;
  const own = await one<{ n: number }>("SELECT count(*)::int AS n FROM rate_card WHERE lower(roll_type)=lower($1)", [n]);
  if ((own?.n ?? 0) > 0) return;
  await run("INSERT INTO roll_options (kind, name) VALUES ('roller',$1) ON CONFLICT DO NOTHING", [n]);
}
export async function registerWorkKind(name: string) {
  const n = name.trim();
  if (!n) return;
  await run("INSERT INTO roll_options (kind, name) VALUES ('work',$1) ON CONFLICT DO NOTHING", [n]);
}

/** Reads roll type, coating, size, drawing no. and quantity from a mail into the enquiry (only if it has no rolls yet). Returns how many it added. */
/** The stronger reader: Claude reads the enquiry mail and its attached drawings together. */
async function aiRolls(enquiryId: number): Promise<number> {
  const e = await one<{ t: string; hex: string | null }>(
    "SELECT e.enquiry_type AS t, (SELECT m.thread_hex FROM emails m WHERE m.enquiry_id=e.id AND m.direction='in' AND (lower(m.classification)='enquiry' OR m.ai_verdict='enquiry') AND m.thread_hex IS NOT NULL ORDER BY m.sent_at LIMIT 1) AS hex FROM enquiries e WHERE e.id=$1", [enquiryId]);
  // an enquiry started by a later mail of a thread that already had another enquiry is read from THAT mail only
  const own = await one<{ hex: string; mid: string }>(
    `SELECT m.thread_hex AS hex, m.gmail_msg_id AS mid FROM emails m WHERE m.enquiry_id=$1 AND m.inbox_status='created' AND m.thread_hex IS NOT NULL
       AND EXISTS (SELECT 1 FROM emails o WHERE o.thread_hex=m.thread_hex AND o.enquiry_id IS NOT NULL AND o.enquiry_id<>m.enquiry_id AND o.sent_at<m.sent_at) ORDER BY m.sent_at DESC LIMIT 1`, [enquiryId]);
  if (!e?.hex && !own) return 0;
  const { readEnquiryWithAI, aiToForm } = await import("./aiEnquiryRead");
  const ai = own ? await readEnquiryWithAI(own.hex, own.mid) : await readEnquiryWithAI(e!.hex!);
  if (!ai?.rolls.length) return 0;
  const fd = new FormData(); aiToForm(fd, ai);
  const wt = e?.t ?? "jobwork";
  const n = await insertRollsFromForm(enquiryId, fd, wt, ai.kind ?? "");
  if (ai.kind && wt === "jobwork") await run("UPDATE enquiries SET jobwork_types=COALESCE(NULLIF(jobwork_types,''),$2) WHERE id=$1", [enquiryId, ai.kind]);
  if (n) await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Rolls read from the mail and drawings',$2)", [enquiryId, `${n} roll line(s)`]);
  return n;
}

/** The roller table in the client's first mail of this enquiry that has one (empty when there is none). */
export async function tableRollsOf(enquiryId: number): Promise<TableRoll[]> {
  const mails = await query<{ h: string }>("SELECT body_html AS h FROM emails WHERE enquiry_id=$1 AND direction='in' AND body_html ILIKE '%<table%' ORDER BY sent_at LIMIT 5", [enquiryId]);
  for (const m of mails) { const t = rollsFromTable(m.h); if (t.length) return t; }
  return [];
}

/** Puts the table's rows on the enquiry, one roller line per row, after the lines it already has. */
export async function insertTableRolls(enquiryId: number, rolls: TableRoll[]): Promise<number> {
  const e = await one<{ t: string }>("SELECT enquiry_type AS t FROM enquiries WHERE id=$1", [enquiryId]);
  if (!e) return 0;
  const work = e.t === "new_roll" ? "new_roll" : "jobwork";
  const kind = joinKinds(rolls.map((r) => r.job_kind)) ?? "";
  let ln = (await one<{ n: number }>("SELECT COALESCE(max(line_no),0)::int AS n FROM enquiry_rolls WHERE enquiry_id=$1", [enquiryId]))!.n;
  for (const r of rolls) {
    const keys = ["roll_type", ...FIELDS.map((f) => f.key as string)];
    const v = keys.map((k) => (r as unknown as Record<string, string | number | null>)[k] ?? null);
    const src = Object.fromEntries(keys.filter((_, i) => v[i] !== null).map((k) => ["src:" + k, "message"]));
    const status = { ...statusOf(work, r.job_kind ?? kind, r as unknown as Record<string, unknown>), ...src };
    await run(`INSERT INTO enquiry_rolls (enquiry_id, line_no, ${keys.join(", ")}, qty, job_kind, field_status) VALUES ($1, $2, ${keys.map((_, i) => `$${i + 3}`).join(", ")}, $${keys.length + 3}, $${keys.length + 4}, $${keys.length + 5})`,
      [enquiryId, ++ln, ...v, r.qty, r.job_kind, JSON.stringify(status)]);
    if (r.roll_type) await registerRoller(r.roll_type);
  }
  if (work === "jobwork" && kind) { await run("UPDATE enquiries SET jobwork_types=COALESCE(NULLIF(jobwork_types,''),$2) WHERE id=$1", [enquiryId, kind]); await registerWorkKind(kind); }
  return rolls.length;
}

export async function readRollsInto(enquiryId: number, subject: string | null, body: string | null, atts: { filename: string }[] = []): Promise<number> {
  const has = await one<{ n: number }>("SELECT count(*)::int AS n FROM enquiry_rolls WHERE enquiry_id=$1", [enquiryId]);
  if ((has?.n ?? 0) > 0) return 0;
  const table = await tableRollsOf(enquiryId).catch(() => []);
  if (table.length) {
    const n = await insertTableRolls(enquiryId, table);
    await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Rolls read from the table in the mail',$2)", [enquiryId, `${n} roll line(s)`]);
    return n;
  }
  const viaAI = await aiRolls(enquiryId).catch(() => 0);
  if (viaAI > 0) return viaAI;
  // the plain-text fallback: the new text of the mail only, and not the subject of a reply (it is the old thread's title)
  const reply = /^\s*(re|fw|fwd)\s*:/i.test(subject ?? "");
  const p = parseMail(reply ? null : subject, reply ? stripQuoted(body) : body, atts);
  const kind = p.work.join(", ");
  let ln = 0;
  for (const r of p.rolls) {
    ln++;
    const status = { ...statusOf(p.type, kind, { dia: r.dia, fl: r.fl, coating: r.coating, drawing_no: r.drawing_no, other_spec: r.other_spec }), ...(r.notes ?? {}) };
    await run(
      `INSERT INTO enquiry_rolls (enquiry_id, line_no, roll_type, coating, qty, dia, fl, other_spec, drawing_no, field_status) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [enquiryId, ln, r.roll_type, r.coating, r.qty, r.dia, r.fl, r.other_spec, r.drawing_no, JSON.stringify(status)]);
  }
  if (p.work.length) await run("UPDATE enquiries SET jobwork_types=COALESCE(NULLIF(jobwork_types,''),$2) WHERE id=$1 AND enquiry_type='jobwork'", [enquiryId, p.work.join(", ")]);
  if (ln) await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Rolls read from the mail',$2)", [enquiryId, `${ln} roll line(s)`]);
  return ln;
}

const ADD_MARK = "__add__";
const ftxt = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" && v.trim() !== "" && v.trim() !== ADD_MARK ? v.trim() : null; };
const fnum = (f: FormData, k: string) => { const v = ftxt(f, k); if (v === null) return null; const x = Number(v.replace(/,/g, "")); return Number.isFinite(x) ? x : null; };

/** The rolls typed (or confirmed) on the "create enquiry" form: roll_count, then r0_*, r1_* ... Returns how many were saved. */
export async function insertRollsFromForm(enquiryId: number, f: FormData, work: string, kind: string): Promise<number> {
  const count = parseInt(String(f.get("roll_count") ?? "0"), 10) || 0;
  let ln = 0;
  for (let i = 0; i < count; i++) {
    const p = `r${i}_`;
    const roller = ftxt(f, p + "roller_new") ?? ftxt(f, p + "roller");
    const coating = ftxt(f, p + "coating_new") ?? ftxt(f, p + "coating");
    const ours = ftxt(f, p + "ourcoat_new") ?? ftxt(f, p + "ourcoat");
    const vals: Record<string, string | number | null> = {};
    for (const fd of FIELDS) vals[fd.key] = fd.key === "coating" ? coating : fd.kind === "num" ? fnum(f, p + fd.key) : ftxt(f, p + fd.key);
    if (!roller && !FIELDS.some((fd) => vals[fd.key] !== null && vals[fd.key] !== "")) continue; // an empty roll block
    const manualNa = FIELDS.map((x) => x.key).filter((k) => f.get(`${p}na_${k}`) === "1");
    const status = statusOf(work, kind, vals, manualNa);
    const qty = Math.max(1, Math.round(fnum(f, p + "qty") ?? 1));
    ln++;
    const cols = ["roll_type", ...FIELDS.map((x) => x.key), "qty", "field_status", "our_coating", "job_kind"];
    await run(`INSERT INTO enquiry_rolls (enquiry_id, line_no, ${cols.join(", ")}) VALUES ($${cols.length + 1}, $${cols.length + 2}, ${cols.map((_, j) => `$${j + 1}`).join(", ")})`,
      [roller, ...FIELDS.map((x) => vals[x.key]), qty, JSON.stringify(status), ours, ftxt(f, p + "job_kind"), enquiryId, ln]);
    if (roller) await registerRoller(roller);
  }
  if (work === "jobwork" && kind) await registerWorkKind(kind);
  return ln;
}
