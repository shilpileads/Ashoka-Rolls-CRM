// Server side: the lookup tables (versioned, editable) and the saved costing of an enquiry roller line. All numbers come from the pure functions; this file only stores and loads.
import { query, run } from "../db";
import { SEED_TABLES } from "./seed";
import { costJobWork } from "./jobWork";
import { costNewRoll } from "./newRoll";
import { stable, type CostVersion, type QuotedPrice } from "./versions";
import { TABLE_NAMES, type JobWorkInput, type NewRollInput, type TableName, type TableVersions, type Tables } from "./types";

/** Fills the tables from the spec the first time only. After that the database copy is the only source. */
async function ensureSeeded() {
  for (const n of TABLE_NAMES) {
    const have = await query<{ c: number }>("SELECT count(*)::int AS c FROM cost_tables WHERE name=$1", [n]);
    if (!have[0]?.c) await run("INSERT INTO cost_tables (name, version, data, note) VALUES ($1, 1, $2::jsonb, 'From the build spec, November 2026')", [n, JSON.stringify(SEED_TABLES[n])]);
  }
}

/** The newest version of every table, and which versions those are. `at` (a version map) loads exactly those versions, to reproduce an old costing. */
export async function loadTables(at?: TableVersions): Promise<{ tables: Tables; versions: TableVersions }> {
  await ensureSeeded();
  const rows = await query<{ name: TableName; version: number; data: unknown }>(
    `SELECT DISTINCT ON (name) name, version, data FROM cost_tables ${at ? "WHERE " + TABLE_NAMES.map((_, k) => `(name=$${k * 2 + 1} AND version=$${k * 2 + 2})`).join(" OR ") : ""} ORDER BY name, version DESC`,
    at ? TABLE_NAMES.flatMap((n) => [n, at[n] ?? 0]) : []);
  const tables = {} as Record<TableName, unknown>; const versions: TableVersions = {};
  for (const r of rows) { tables[r.name] = r.data; versions[r.name] = r.version; }
  for (const n of TABLE_NAMES) if (!tables[n]) tables[n] = SEED_TABLES[n];   // an old costing that references a version that is gone falls back to the newest
  return { tables: tables as unknown as Tables, versions };
}

export async function saveTableVersion(name: TableName, data: unknown, userId: number | null, note: string) {
  const v = await query<{ v: number }>("SELECT COALESCE(max(version),0)+1 AS v FROM cost_tables WHERE name=$1", [name]);
  await run("INSERT INTO cost_tables (name, version, data, created_by, note) VALUES ($1,$2,$3::jsonb,$4,$5)", [name, v[0].v, JSON.stringify(data), userId, note.slice(0, 200)]);
  return v[0].v;
}

export interface SavedCosting {
  id: number; enquiry_id: number; roll_id: number | null; kind: "new_roll" | "job_work";
  inputs: NewRollInput | JobWorkInput; typed: string[]; table_versions: TableVersions;
  total: number | null; status: "draft" | "approved"; approved_by: number | null; approved_by_name: string | null; approved_at: string | null; approved_total: number | null;
  updated_at: string; updated_by_name: string | null;
}

export async function getCosting(enquiryId: number, rollId: number | null): Promise<SavedCosting | null> {
  const r = await query<SavedCosting>(
    `SELECT c.id, c.enquiry_id, c.roll_id, c.kind, c.inputs, c.typed, c.table_versions, c.total, c.status, c.approved_by, ab.name AS approved_by_name, c.approved_at::text AS approved_at,
            c.approved_total, c.updated_at::text AS updated_at, ub.name AS updated_by_name
     FROM enquiry_costings c LEFT JOIN app_users ab ON ab.id=c.approved_by LEFT JOIN app_users ub ON ub.id=c.updated_by
     WHERE c.enquiry_id=$1 AND COALESCE(c.roll_id,0)=COALESCE($2::int,0)`, [enquiryId, rollId]);
  return r[0] ?? null;
}

/** Saves the costing. The result is worked out HERE from the inputs and the table versions (never trusted from the screen). Any change after approval puts it back to draft. */
export async function saveCosting(a: { enquiryId: number; rollId: number | null; kind: "new_roll" | "job_work"; inputs: NewRollInput | JobWorkInput; typed: string[]; userId: number | null }) {
  const { tables, versions } = await loadTables();
  const result = a.kind === "new_roll" ? costNewRoll(a.inputs as NewRollInput, tables) : costJobWork(a.inputs as JobWorkInput, tables);
  const total = a.kind === "job_work" ? (result as ReturnType<typeof costJobWork>).total : (result as ReturnType<typeof costNewRoll>).total;
  const prev = await getCosting(a.enquiryId, a.rollId);
  const same = prev && stable(prev.inputs) === stable(a.inputs) && stable(prev.table_versions) === stable(versions);   // the order the boxes are listed in is not a change
  // the first change to a costing that was approved or already quoted: the figures as they stand are kept as the original before they are written over
  if (prev && !same) await keepOriginal(a.enquiryId, a.rollId, a.userId);
  await run(
    `INSERT INTO enquiry_costings (enquiry_id, roll_id, kind, inputs, typed, table_versions, result, total, updated_by)
     VALUES ($1,$2,$3,$4::jsonb,$5::jsonb,$6::jsonb,$7::jsonb,$8,$9)
     ON CONFLICT (enquiry_id, COALESCE(roll_id, 0)) DO UPDATE SET kind=$3, inputs=$4::jsonb, typed=$5::jsonb, table_versions=$6::jsonb, result=$7::jsonb, total=$8, updated_by=$9, updated_at=now(),
       status=CASE WHEN $10::boolean THEN enquiry_costings.status ELSE 'draft' END,
       approved_by=CASE WHEN $10::boolean THEN enquiry_costings.approved_by ELSE NULL END, approved_at=CASE WHEN $10::boolean THEN enquiry_costings.approved_at ELSE NULL END,
       approved_total=CASE WHEN $10::boolean THEN enquiry_costings.approved_total ELSE NULL END`,
    [a.enquiryId, a.rollId, a.kind, JSON.stringify(a.inputs), JSON.stringify(a.typed), JSON.stringify(versions), JSON.stringify(result), total, a.userId, !!same]);
  // the location is the enquiry's, not one roller line's: the other lines of this enquiry (not approved ones) take the same text
  const contact = String((a.inputs as { contact?: string }).contact ?? "").trim();
  if (contact) await run("UPDATE enquiry_costings SET inputs=jsonb_set(inputs,'{contact}',to_jsonb($3::text)) WHERE enquiry_id=$1::int AND COALESCE(roll_id,0)<>COALESCE($2::int,0) AND status<>'approved' AND COALESCE(inputs->>'contact','')<>$3::text", [a.enquiryId, a.rollId, contact]).catch(() => {});
  // the quantity on the costing sheet is the quantity of that roller line, so every screen says the same
  const qty = Math.round(Number((a.inputs as { qty?: number | null }).qty));
  if (a.rollId != null && qty > 0) await run("UPDATE enquiry_rolls SET qty=$3 WHERE id=$2 AND enquiry_id=$1 AND qty IS DISTINCT FROM $3", [a.enquiryId, a.rollId, qty]);
  // one activity line per half hour of editing, always carrying the latest total
  const detail = total == null ? "Costing started (total still NA)" : `Costing total Rs ${Math.round(total).toLocaleString("en-IN")} for one roller`;
  const upd = await query<{ id: number }>("UPDATE activity SET detail=$2, at=now() WHERE id=(SELECT id FROM activity WHERE enquiry_id=$1 AND action='Costing saved' AND at > now() - interval '30 minutes' ORDER BY at DESC LIMIT 1) RETURNING id", [a.enquiryId, detail]);
  if (!upd.length) await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,'Costing saved',$3)", [a.enquiryId, a.userId, detail]);
  return { total, result };
}

/** The MD / admin approves the saved numbers. Only possible when the total is a number (nothing NA). */
export async function approveCosting(enquiryId: number, rollId: number | null, approverId: number, markedByName: string | null = null) {
  const c = await getCosting(enquiryId, rollId);
  if (!c) return { ok: false, error: "Nothing saved yet." };
  const fp = Number((c.inputs as { finalPrice?: number | null }).finalPrice);
  const eff = Number.isFinite(fp) && fp > 0 ? fp : c.total;   // the price that goes on the quotation: the final price if one was typed
  if (eff == null) return { ok: false, error: "The total is still NA: fill the red items first, or type a final price." };
  const ap = (await query<{ name: string }>("SELECT name FROM app_users WHERE id=$1 AND active", [approverId]))[0];
  if (!ap) return { ok: false, error: "Pick who approved it." };
  await run("UPDATE enquiry_costings SET status='approved', approved_by=$3, approved_at=now(), approved_total=$4 WHERE enquiry_id=$1 AND COALESCE(roll_id,0)=COALESCE($2::int,0)", [enquiryId, rollId, approverId, eff]);
  // what was approved is kept for good: the first approval is the original
  const had = (await listVersions(enquiryId, rollId));
  // approving figures that are already the latest column adds no second, identical column: the approval is on the costing itself
  const lastV = had[had.length - 1];
  if (lastV && !had.every((v) => !v.original) && stable(lastV.inputs) === stable(c.inputs) && Math.round(lastV.total ?? -1) === Math.round(c.total ?? -1)) {
    await run("UPDATE costing_versions SET note=$2 WHERE id=$1", [lastV.id, `Approved by ${ap.name} at Rs ${Math.round(eff).toLocaleString("en-IN")}`]);
  } else
  await copyCurrent(enquiryId, rollId, had.some((v) => v.original) ? "Approved again" : "Original", `Approved by ${ap.name} at Rs ${Math.round(eff).toLocaleString("en-IN")}`, !had.some((v) => v.original), approverId);
  await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,'Costing approved',$3)", [enquiryId, approverId, `Rs ${Math.round(eff).toLocaleString("en-IN")} for one roller${eff !== c.total && c.total != null ? ` (costing came to Rs ${Math.round(c.total).toLocaleString("en-IN")})` : ""}, approved by ${ap.name}${markedByName && markedByName !== ap.name ? ` (marked in the app by ${markedByName})` : ""}`]);
  return { ok: true };
}

/** Throws the saved costing of a roller line away, so the sheet is filled again from the enquiry. An approved costing is only reset by an admin. */
export async function resetCosting(enquiryId: number, rollId: number | null, userId: number | null, isAdmin: boolean) {
  const c = await getCosting(enquiryId, rollId);
  if (!c) return { ok: true };
  if (c.status === "approved" && !isAdmin) return { ok: false, error: "This costing is approved: only Mohit / an admin can start it again." };
  await keepOriginal(enquiryId, rollId, userId);
  await run("DELETE FROM enquiry_costings WHERE enquiry_id=$1 AND COALESCE(roll_id,0)=COALESCE($2::int,0)", [enquiryId, rollId]);
  await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,'Costing started again from the enquiry',NULL)", [enquiryId, userId]);
  return { ok: true };
}

export async function unapproveCosting(enquiryId: number, rollId: number | null, userId: number) {
  await run("UPDATE enquiry_costings SET status='draft', approved_by=NULL, approved_at=NULL, approved_total=NULL WHERE enquiry_id=$1 AND COALESCE(roll_id,0)=COALESCE($2::int,0)", [enquiryId, rollId]);
  await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,'Costing approval withdrawn',NULL)", [enquiryId, userId]);
}

const SAME_LINE = "enquiry_id=$1 AND COALESCE(roll_id,0)=COALESCE($2::int,0)";

export async function listVersions(enquiryId: number, rollId: number | null): Promise<CostVersion[]> {
  return query<CostVersion>(
    `SELECT v.id, v.label, v.note, to_char(v.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS at, u.name AS by, v.is_original AS original, v.inputs, v.typed, v.result, v.total, v.final_price AS "finalPrice"
     FROM costing_versions v LEFT JOIN app_users u ON u.id=v.created_by WHERE v.enquiry_id=$1 AND COALESCE(v.roll_id,0)=COALESCE($2::int,0) ORDER BY v.created_at, v.id`, [enquiryId, rollId]);
}

/** Copies the saved costing, as it stands, into the versions. */
async function copyCurrent(enquiryId: number, rollId: number | null, label: string, note: string, original: boolean, userId: number | null) {
  await run(
    `INSERT INTO costing_versions (enquiry_id, roll_id, kind, label, note, inputs, typed, table_versions, result, total, final_price, is_original, created_by, created_at)
     SELECT enquiry_id, roll_id, kind, $3, $4, inputs, typed, table_versions, result, total, NULLIF(inputs->>'finalPrice','')::float8, $5, $6, updated_at FROM enquiry_costings WHERE ${SAME_LINE}`,
    [enquiryId, rollId, label, note || null, original, userId]);
}

/** The saved costing, exactly as saved (figures and result), becomes Costing 1 of the columns view when nothing is kept yet. */
export async function ensureFirstColumn(enquiryId: number, rollId: number | null, userId: number | null) {
  if ((await listVersions(enquiryId, rollId)).length) return;
  await copyCurrent(enquiryId, rollId, "Original", "As it was saved", true, userId);
}

/** Keeps the original of a costing that was approved or quoted, if none is kept yet. */
async function keepOriginal(enquiryId: number, rollId: number | null, userId: number | null) {
  if ((await listVersions(enquiryId, rollId)).some((v) => v.original)) return;
  const c = await getCosting(enquiryId, rollId);
  if (!c) return;
  const quoted = await query("SELECT 1 FROM quotes WHERE enquiry_id=$1 AND NOT is_test LIMIT 1", [enquiryId]);
  if (c.status !== "approved" && !quoted.length) return;   // still being made: nothing to compare with yet
  await copyCurrent(enquiryId, rollId, "Original", c.status === "approved" ? "As approved, kept before the first change" : "As it stood after the quotation, kept before the first change", true, userId);
}

/** Records figures as a version (worked out here, never trusted from the screen). The saved costing and its approval are not touched. */
export async function recordVersion(a: { enquiryId: number; rollId: number | null; kind: "new_roll" | "job_work"; inputs: NewRollInput | JobWorkInput; typed: string[]; note: string; original: boolean; userId: number | null; madeAt: string | null }) {
  const { tables, versions } = await loadTables();
  const result = a.kind === "new_roll" ? costNewRoll(a.inputs as NewRollInput, tables) : costJobWork(a.inputs as JobWorkInput, tables);
  const have = await listVersions(a.enquiryId, a.rollId);
  const original = a.original || !have.some((v) => v.original);
  if (original) await run(`UPDATE costing_versions SET is_original=false WHERE ${SAME_LINE}`, [a.enquiryId, a.rollId]);
  const label = original ? "Original" : `Version ${have.length + (have.some((v) => v.original) ? 1 : 2)}`;
  const fp = Number((a.inputs as { finalPrice?: number | null }).finalPrice);
  await run(
    `INSERT INTO costing_versions (enquiry_id, roll_id, kind, label, note, inputs, typed, table_versions, result, total, final_price, is_original, created_by, created_at)
     VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8::jsonb,$9::jsonb,$10,$11,$12,$13,COALESCE($14::timestamptz, now()))`,
    [a.enquiryId, a.rollId, a.kind, label, a.note || null, JSON.stringify(a.inputs), JSON.stringify(a.typed), JSON.stringify(versions), JSON.stringify(result), result.total, Number.isFinite(fp) && fp > 0 ? fp : null, original, a.userId, a.madeAt]);
  await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,'Costing version recorded',$3)", [a.enquiryId, a.userId, `${label}${result.total != null ? `: costing Rs ${Math.round(result.total).toLocaleString("en-IN")}` : ""}${Number.isFinite(fp) && fp > 0 ? `, price Rs ${Math.round(fp).toLocaleString("en-IN")}` : ""}${a.note ? ` (${a.note})` : ""}`]);
}

/** The price each quotation gave for this roller, oldest first. */
export async function quotedPrices(enquiryId: number, rollId: number | null): Promise<QuotedPrice[]> {
  if (rollId == null) return [];
  return query<QuotedPrice>(
    `SELECT regexp_replace(q.quote_no, '^.*/', '') AS no, q.revision, q.quote_date::text AS date, l.unit_price::float8 AS price FROM quote_lines l JOIN quotes q ON q.id=l.quote_id
     WHERE q.enquiry_id=$1 AND l.roll_id=$2 AND NOT q.is_test AND l.unit_price > 0 ORDER BY q.revision, q.id, l.line_no`, [enquiryId, rollId]);
}

/** Changes a saved costing column. What it held before is copied to costing_version_history first, so nothing is ever lost. The saved costing the quotation reads is not touched here. */
export async function updateVersion(a: { versionId: number; enquiryId: number; rollId: number | null; inputs: NewRollInput | JobWorkInput; typed: string[]; userId: number | null }) {
  const old = (await query<{ kind: "new_roll" | "job_work"; label: string; total: number | null; final_price: number | null }>(`SELECT kind, label, total, final_price FROM costing_versions WHERE id=$3 AND ${SAME_LINE}`, [a.enquiryId, a.rollId, a.versionId]))[0];
  if (!old) throw new Error("That costing is not on this roller.");
  await run(
    `INSERT INTO costing_version_history (version_id, enquiry_id, roll_id, label, note, inputs, typed, table_versions, result, total, final_price, changed_by)
     SELECT id, enquiry_id, roll_id, label, note, inputs, typed, table_versions, result, total, final_price, $2 FROM costing_versions WHERE id=$1`, [a.versionId, a.userId]);
  const { tables, versions } = await loadTables();
  const result = old.kind === "new_roll" ? costNewRoll(a.inputs as NewRollInput, tables) : costJobWork(a.inputs as JobWorkInput, tables);
  const fp = Number((a.inputs as { finalPrice?: number | null }).finalPrice);
  const why = String((a.inputs as { finalReason?: string }).finalReason ?? "").trim();
  await run("UPDATE costing_versions SET inputs=$2::jsonb, typed=$3::jsonb, table_versions=$4::jsonb, result=$5::jsonb, total=$6, final_price=$7, note=COALESCE(NULLIF($8,''), note) WHERE id=$1",
    [a.versionId, JSON.stringify(a.inputs), JSON.stringify(a.typed), JSON.stringify(versions), JSON.stringify(result), result.total, Number.isFinite(fp) && fp > 0 ? fp : null, why.slice(0, 400)]);
  const rs = (x: number | null | undefined) => (x == null ? "NA" : `Rs ${Math.round(x).toLocaleString("en-IN")}`);
  await run("INSERT INTO activity (enquiry_id, by_user, action, detail) VALUES ($1,$2,'Costing column changed',$3)", [a.enquiryId, a.userId, `${old.label}: costing ${rs(old.total)} to ${rs(result.total)}, price ${rs(old.final_price ?? old.total)} to ${rs(Number.isFinite(fp) && fp > 0 ? fp : result.total)}`]);
}
