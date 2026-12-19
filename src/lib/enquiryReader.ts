// Reads a SAVED enquiry properly: the client's message (what they want, how many, which sizes) AND every attached drawing (vision), then puts the result on the enquiry's roller lines.
// The message decides what is wanted (roller, coating, quantity); the drawing fills the sizes and details the message does not give. Nothing is guessed: what is not stated stays empty.
// Used when an enquiry is saved from the desk and by the costing dashboard, so the dashboard starts from a well-read enquiry.
import { one, query, run } from "./db";
import { addAddress } from "./addresses";
import { readText, type TextRead } from "./textRead";
import { joinKinds } from "./rollTable";
import { tableRollsOf } from "./rollRead";
import { drawingReadConfigured, readDrawingShared, type DrawingRoll } from "./drawingRead";
import { FIELDS, statusOf } from "./rollSpec";
import { coatAllowFor } from "./costRules";
import { drawingKey, hiddenDrawingKeys, NOT_A_DRAWING_FILE } from "./hiddenDrawings";

type Vals = Record<string, string | number | null>;
const MARK = "Enquiry read from the message and drawings";
const norm = (x: unknown) => String(x ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
/** The AI reader sometimes fails once (busy, a dropped connection): try again a couple of times before giving up, so an enquiry is not left unread. */
async function again<T>(f: () => Promise<T | null>, tries = 3): Promise<T | null> {
  for (let k = 0; k < tries; k++) {
    try { const r = await f(); if (r) return r; } catch { /* try again */ }
    if (k < tries - 1) await new Promise((r) => setTimeout(r, 1500 * (k + 1)));
  }
  return null;
}
const PART = /housing|libran|labyrinth|cover|deflector|pedestal|bracket|stand|sleeve|bush|flange|ring\b/i;
const words = (x: unknown) => String(x ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w && !["roll", "rolls", "roller", "nos", "no", "top", "bottom", "for", "the", "and", "section", "new", "of"].includes(w));
const blank = (v: unknown) => v === null || v === undefined || String(v).trim() === "";
const NUM = new Set(FIELDS.filter((f) => f.kind === "num").map((f) => f.key as string));

export async function readSavedEnquiry(enquiryId: number, opts: { force?: boolean } = {}): Promise<{ read: boolean; rolls: number; note: string }> {
  if (!drawingReadConfigured()) return { read: false, rolls: 0, note: "The AI reader is not set up." };
  const e = await one<{ enquiry_type: string; jobwork_types: string | null; subject: string | null; client_message: string | null; remarks: string | null }>(
    "SELECT enquiry_type, jobwork_types, subject, client_message, remarks FROM enquiries WHERE id=$1", [enquiryId]);
  if (!e) return { read: false, rolls: 0, note: "Enquiry not found." };
  const already = await one("SELECT 1 FROM activity WHERE enquiry_id=$1 AND action=$2 LIMIT 1", [enquiryId, MARK]);
  const have = await query<{ id: number; line_no: number; dia: number | null; fl: number | null; roll_type: string | null; drawing_no: string | null }>("SELECT id, line_no, dia, fl, roll_type, drawing_no FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no, id", [enquiryId]);
  // read once (a first pass fills what is still blank, also on an enquiry whose rollers already have a size from the desk)

  // the words: the pasted message, the subject, and (for an enquiry made from a mail) the first mail from the client
  const mail = await one<{ b: string | null }>("SELECT left(COALESCE(body_text, snippet), 12000) AS b FROM emails WHERE enquiry_id=$1 AND direction='in' ORDER BY sent_at LIMIT 1", [enquiryId]);
  const text = [e.client_message, mail?.b, e.remarks, e.subject].filter((x) => x && String(x).trim()).join("\n\n");

  // the drawings: files kept on the enquiry, and attachments of its mails
  const docs = await query<{ p: string }>(
    `SELECT replace(replace(d.url, 'file:///', ''), '/', '\\') AS p FROM documents d WHERE d.enquiry_id=$1 AND d.name !~* '(logo|signature|ARLLP|banner|facebook|linkedin|twitter|instagram)' AND d.kind IN ('drawing','enquiry','other') AND d.url LIKE 'file:///%' AND d.name ~* '\\.(pdf|png|jpe?g|tiff?|webp)$'
     UNION SELECT a.saved_path FROM email_attachments a JOIN emails m ON m.gmail_msg_id=a.email_key WHERE m.enquiry_id=$1 AND a.saved_path IS NOT NULL AND a.filename ~* '\\.(pdf|png|jpe?g|tiff?|webp)$' AND COALESCE(a.size,100000) >= 20000 AND ${NOT_A_DRAWING_FILE} LIMIT 6`, [enquiryId]).catch(() => []);
  const hid = await hiddenDrawingKeys(enquiryId).catch(() => new Set<string>());
  const files = [...new Set(docs.map((d) => d.p).filter((p) => p && !hid.has(drawingKey(p))))].slice(0, 4);
  // read once; but a drawing put on the enquiry after that (one the reader has not seen) is read when the enquiry is next opened, and fills what is still blank
  const seenRows = files.length ? await query<{ path: string }>("SELECT path FROM drawing_reads WHERE path = ANY($1::text[])", [files]).catch(() => []) : [];
  const unread = files.filter((x) => !seenRows.some((r) => r.path === x));
  if (!opts.force && already && !unread.length) return { read: false, rolls: have.length, note: "Already read." };
  // rollers taken from a table in the mail are complete as they are: they are not read over (a person asks for that with "read again")
  if (!opts.force && have.length && await one("SELECT 1 FROM activity WHERE enquiry_id=$1 AND action='Rolls read from the table in the mail' LIMIT 1", [enquiryId])) return { read: false, rolls: have.length, note: "Read from the table in the mail." };

  let tr: TextRead | null = text.trim().length >= 15 ? await again(() => readText(text)) : null;
  // a roller table in the client's mail is the list of rollers, row by row as written; the rows are never merged
  const table = await tableRollsOf(enquiryId).catch(() => []);
  if (table.length) tr = { ...(tr ?? { company: null, contact_name: null, contact_email: null, contact_phone: null, client_ref: null, work: "jobwork" as const }), kind: tr?.kind ?? joinKinds(table.map((r) => r.job_kind)), rolls: table };
  // the same roller listed twice ("2 nos for PM-1 and PM-4" read as two entries) is one line: same name, size and coating; the quantity is the total when each entry says 1, else the larger one
  if (!table.length && tr && tr.rolls.length > 1) {
    const keyOf = (r: { roll_type?: unknown; coating?: unknown; dia?: unknown; fl?: unknown }) => [r.roll_type, r.coating, r.dia, r.fl].map((v) => String(v ?? "").toLowerCase().trim()).join("|");
    const merged: typeof tr.rolls = [];
    for (const r of tr.rolls) {
      const same = merged.find((m) => keyOf(m) === keyOf(r));
      if (!same) { merged.push({ ...r }); continue; }
      const a = Number(same.qty) || 1, b = Number(r.qty) || 1;
      same.qty = a === 1 && b === 1 ? 2 : Math.max(a, b);
      for (const k of Object.keys(r) as (keyof typeof r)[]) { if ((same[k] === null || same[k] === undefined || String(same[k]).trim() === "") && r[k] != null) (same as Record<string, unknown>)[k as string] = r[k]; }
    }
    tr.rolls = merged;
  }
  // the place the client named ("location - Palampur") is kept on the company, and as its address when it has none
  if (tr?.city?.trim()) {
    const cl = await one<{ client_id: number; address_id: number | null }>("SELECT client_id, address_id FROM enquiries WHERE id=$1", [enquiryId]);
    if (cl) {
      const city = tr.city.trim(), state = tr.state?.trim() || null;
      await run("UPDATE clients SET city=COALESCE(NULLIF(city,''), $2), state=COALESCE(NULLIF(state,''), $3) WHERE id=$1", [cl.client_id, city, state]);
      if (!cl.address_id) {
        const addrs = await query<{ id: number }>("SELECT id FROM client_addresses WHERE client_id=$1 ORDER BY id LIMIT 1", [cl.client_id]);
        const aid = addrs[0]?.id ?? await addAddress(cl.client_id, null, city, state);
        if (aid) await run("UPDATE enquiries SET address_id=$2 WHERE id=$1 AND address_id IS NULL", [enquiryId, aid]);
      }
    }
  }
  const draws: { roll: DrawingRoll; file: string }[] = []; const unsure = new Set<string>();
  for (const f of files) {
    try {
      const dr = await again(() => readDrawingShared(f), 2);
      if (!dr) continue;
      const list: DrawingRoll[] = dr.rolls?.length ? dr.rolls : [{ values: dr.values, unsure: dr.unsure }];
      // a drawing sheet also lists the parts that go with the roller (bearing housing, libran ring, covers, deflector rings): those are not rollers and never become roller lines
      const isRoller = (r: DrawingRoll) => (r.values.dia != null && r.values.fl != null) || (/roll/i.test(String(r.values.roller_type ?? r.values.roll_type ?? "")) && !PART.test(String(r.values.roller_type ?? r.values.roll_type ?? "")));
      const keep = list.filter(isRoller);
      // a picture with nothing readable on it (a signature, a photo that is not a drawing) gives no roller line at all
      const hasValues = (r: DrawingRoll) => Object.values(r.values).some((v) => v !== null && v !== undefined && String(v).trim() !== "");
      for (const r of (keep.length ? keep : list.slice(0, 1)).filter(hasValues)) { draws.push({ roll: r, file: f }); r.unsure.forEach((u) => unsure.add(u)); }
    } catch { /* a drawing that cannot be read is left for a person */ }
  }

  // merge: the message says WHAT is wanted; the drawing fills what the message does not say
  const lines: Vals[] = [], srcs: Record<string, string>[] = [];   // srcs: for each line, which of its values came from the message and which from a drawing
  const used = new Set<number>();
  const fromDraw = (d: DrawingRoll): Vals => ({ ...d.values, roll_type: d.values.roll_type ?? d.values.roller_type ?? null, qty: d.values.quantity ?? null });
  for (const t of tr?.rolls ?? []) {
    const line: Vals = { roll_type: t.roll_type, coating: t.coating, qty: t.qty, dia: t.dia, fl: t.fl, oal: t.oal ?? null, other_spec: t.other_spec, drawing_no: t.drawing_no, coating_thickness: t.coating_thickness ?? null, hardness: t.hardness ?? null, camber: t.camber ?? null, bearing_no: t.bearing_no ?? null, bearing_centre: t.bearing_centre ?? null, shaft_od: t.shaft_od ?? null, shaft_len: t.shaft_len ?? null, shell_od: t.shell_od ?? null, shell_thk: t.shell_thk ?? null, shell_material: t.shell_material ?? null, shaft_material: t.shaft_material ?? null, repair_work: (t as { repair_work?: string | null }).repair_work ?? null, dyn_balancing: t.dyn_balancing ?? null, rate_sqcm: t.rate_sqcm ?? null, price_each: t.price_each ?? null };
    const sr: Record<string, string> = {}; for (const key of Object.keys(line)) if (!blank(line[key])) sr[key] = "message";
    let k = draws.findIndex((d, i) => !used.has(i) && !blank(line.drawing_no) && norm(d.roll.values.drawing_no) === norm(line.drawing_no));
    // the message line "Size press" / "Drive roll" and the drawing of that roller: matched by the words of the name (the Top and the Bottom roll of one size press are one line of the message)
    if (k < 0) {
      const mw = words(line.roll_type);
      const cands = mw.length ? draws.map((d, i) => ({ i, w: words(d.roll.values.roller_type ?? d.roll.values.roll_type) })).filter((c) => !used.has(c.i) && mw.every((x) => c.w.includes(x))).map((c) => c.i) : [];
      if (cands.length) { k = cands[0]; for (const c of cands) used.add(c); }
    }
    if (k < 0 && (tr?.rolls.length ?? 0) === 1 && draws.length === 1) k = 0;
    // one drawing for several lines of the message (the Top roll and Bottom roll of a size press share one assembly drawing): it fills what each line does not say
    let sharedDraw = false;
    if (k < 0 && draws.length === 1 && (tr?.rolls.length ?? 0) > 1) { k = 0; sharedDraw = true; }
    if (k >= 0) { used.add(k); const d = fromDraw(draws[k].roll); for (const key of Object.keys(d)) if (key !== "qty" && !(sharedDraw && key === "other_spec") && blank(line[key]) && !blank(d[key])) { line[key] = d[key]; sr[key] = "drawing"; } }
    lines.push(line); srcs.push(sr);
  }
  // A drawing often shows more rollers than are being asked for (the top and bottom roll of the machine, an old assembly sheet). When the message itself names a roller with its
  // size, that is what is wanted: other rollers on a drawing are only noted in the history, they never become roller lines of their own.
  const asked = (tr?.rolls ?? []).some((t) => t.dia != null && t.fl != null);
  const notAdded: string[] = [];
  draws.forEach((d, i) => {
    if (used.has(i) || (tr?.rolls.length && draws.length <= tr.rolls.length)) return;
    if (asked) { const v = fromDraw(d.roll); notAdded.push([v.roll_type ?? "roller", v.dia && v.fl ? `${v.dia} x ${v.fl}` : v.fl ? `face ${v.fl}` : ""].filter(Boolean).join(" ")); return; }
    const l: Vals = { ...fromDraw(d.roll), qty: d.roll.values.quantity ?? 1 }; lines.push(l); srcs.push(Object.fromEntries(Object.keys(l).filter((key) => !blank(l[key])).map((key) => [key, "drawing"])));
  });
  if (!lines.length) { await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,$2,$3)", [enquiryId, "Enquiry read tried, nothing found", "Nothing could be read: no roller details in the message and no readable drawing"]); return { read: true, rolls: 0, note: "Nothing found to read." }; }

  const work = e.enquiry_type === "new_roll" ? "new_roll" : "jobwork";
  const kind = e.jobwork_types || tr?.kind || "";
  const cols = ["roll_type", ...FIELDS.map((f) => f.key as string)];
  let n = 0;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    // a price written inside the spec text ("New roll, price Rs. 41,50,000/-") belongs in the price, not in the spec
    if (blank(l.price_each) && typeof l.other_spec === "string") {
      const m = /(?:^|[,;.\s])price\s*(?:is|of|:)?\s*(?:Rs\.?|₹|INR)?\s*([\d,]{4,})\s*(?:\/-?|-)?/i.exec(l.other_spec);
      if (m) {
        l.price_each = Number(m[1].replace(/,/g, ""));
        l.other_spec = l.other_spec.replace(m[0], " ").replace(/\s{2,}/g, " ").replace(/^[\s,;.\-]+|[\s,;.\-]+$/g, "");
      }
    }
    // the drawing gives the shell (pipe) OD but not the finished dia (two coating callouts, or none): finished dia = shell OD + coating on each side (the client's thickness if it is one plain number, else the standard 20 mm), the same rule the costing uses the other way round
    if (blank(l.dia) && !blank(l.shell_od) && Number(l.shell_od) > 0) {
      l.dia = Number(l.shell_od) + 2 * coatAllowFor(blank(l.coating_thickness) ? undefined : String(l.coating_thickness));
      (srcs[i] ??= {}).dia = "worked out";
    }
    const vals: Vals = {}; for (const c of cols) { const v = l[c]; vals[c] = blank(v) ? null : NUM.has(c) ? (Number.isFinite(Number(String(v).replace(/,/g, ""))) ? Number(String(v).replace(/,/g, "")) : null) : String(v).trim(); }
    const qty = Math.max(1, Math.round(Number(l.qty) || 1));
    const ex = have[i];
    if (ex) {
      // an existing line is only completed, never overwritten
      const sets = cols.map((c, j) => `${c}=COALESCE(NULLIF(${c}::text,'')${NUM.has(c) ? "::numeric" : ""}, $${j + 1}${NUM.has(c) ? "::numeric" : ""})`).join(", ");
      await run(`UPDATE enquiry_rolls SET ${sets} WHERE id=$${cols.length + 1}`, [...cols.map((c) => vals[c]), ex.id]);
    } else {
      // where each value came from (message or drawing) is kept beside the status, as "src:<field>"
      const status = { ...statusOf(work, kind, vals), ...Object.fromEntries(Object.entries(srcs[i] ?? {}).filter(([key]) => vals[key] != null).map(([key, v]) => ["src:" + key, v])) };
      await run(`INSERT INTO enquiry_rolls (enquiry_id, line_no, ${cols.join(", ")}, qty, field_status) VALUES ($${cols.length + 3}, $${cols.length + 4}, ${cols.map((_, j) => `$${j + 1}`).join(", ")}, $${cols.length + 1}, $${cols.length + 2})`,
        [...cols.map((c) => vals[c]), qty, JSON.stringify(status), enquiryId, have.length + n + 1]);
    }
    n++;
  }
  // a re-read where the message names the lines: lines an earlier read made from parts on a drawing sheet (no word of the message in them, nothing quoted or costed on them) are taken away again
  if (opts.force && tr?.rolls.length && have.length > lines.length) {
    for (const x of have.slice(lines.length)) {
      const used2 = await one("SELECT 1 FROM quote_lines WHERE roll_id=$1 UNION ALL SELECT 1 FROM enquiry_costings WHERE roll_id=$1 LIMIT 1", [x.id]).catch(() => ({}));
      const st = await one<{ field_status: Record<string, string> | null }>("SELECT field_status FROM enquiry_rolls WHERE id=$1", [x.id]);
      const fromMessage = Object.entries(st?.field_status ?? {}).some(([k2, v2]) => k2.startsWith("src:") && v2 === "message");
      if (!used2 && !fromMessage) await run("DELETE FROM enquiry_rolls WHERE id=$1", [x.id]).catch(() => undefined);
    }
  }
  if (work === "jobwork" && tr?.kind) await run("UPDATE enquiries SET jobwork_types=COALESCE(NULLIF(jobwork_types,''),$2) WHERE id=$1", [enquiryId, tr.kind]);
  await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,$2,$3)", [enquiryId, MARK, `${n} roller line(s)${files.length ? `, ${files.length} drawing file(s) read` : ""}${unsure.size ? `. Not sure about: ${[...unsure].slice(0, 8).join(", ")}` : ""}${notAdded.length ? `. Also on a drawing but not asked for, so not added: ${notAdded.slice(0, 4).join("; ")}` : ""}`]);
  return { read: true, rolls: n, note: `${n} roller line(s) read${files.length ? " from the message and " + files.length + " drawing(s)" : " from the message"}.` };
}
