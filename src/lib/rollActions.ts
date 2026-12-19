"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { one, query, run } from "./db";
import { FIELDS, statusOf, tiers, type FieldKey } from "./rollSpec";
import { insertTableRolls, registerRoller, registerWorkKind, tableRollsOf } from "./rollRead";
import { joinKinds } from "./rollTable";

const txt = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" && v.trim() !== "" && v.trim() !== "__add__" ? v.trim() : null; };
const numOf = (f: FormData, k: string) => { const v = txt(f, k); if (v === null) return null; const x = Number(v.replace(/,/g, "")); return Number.isFinite(x) ? x : null; };

/** Adds or updates one roll line. Fields that don't apply are saved as N/A, and relevant ones left empty as "missing, ask the client". */
export async function saveRoll(f: FormData) {
  const eid = parseInt(String(f.get("enquiry_id")), 10);
  if (!Number.isFinite(eid)) redirect("/enquiries");
  const rollId = parseInt(String(f.get("roll_id") ?? ""), 10);

  const work = f.get("work") === "new_roll" ? "new_roll" : "jobwork";
  const kind = txt(f, "work_kind_new") ?? txt(f, "work_kind") ?? "";
  const roller = txt(f, "roller_new") ?? txt(f, "roller");
  const coating = txt(f, "coating_new") ?? txt(f, "coating");
  const ours = txt(f, "ourcoat_new") ?? txt(f, "ourcoat");
  const qty = Math.max(1, Math.round(numOf(f, "qty") ?? 1));

  const vals: Record<string, string | number | null> = {};
  for (const fd of FIELDS) {
    if (fd.key === "coating") { vals.coating = coating; continue; }
    vals[fd.key] = fd.kind === "num" ? numOf(f, fd.key) : txt(f, fd.key);
  }
  const manualNa = FIELDS.map((x) => x.key).filter((k) => f.get(`na_${k}`) === "1");
  const status = statusOf(work, kind, vals as Partial<Record<FieldKey, unknown>>, manualNa);

  const cols = ["roll_type", ...FIELDS.map((x) => x.key), "qty", "field_status", "our_coating"];
  const params: unknown[] = [roller, ...FIELDS.map((x) => vals[x.key]), qty, JSON.stringify(status), ours];
  if (Number.isFinite(rollId)) {
    await run(`UPDATE enquiry_rolls SET ${cols.map((c, i) => `${c}=$${i + 1}`).join(", ")} WHERE id=$${cols.length + 1} AND enquiry_id=$${cols.length + 2}`, [...params, rollId, eid]);
  } else {
    const ln = await one<{ n: number }>("SELECT COALESCE(max(line_no),0)::int+1 AS n FROM enquiry_rolls WHERE enquiry_id=$1", [eid]);
    await run(`INSERT INTO enquiry_rolls (enquiry_id, line_no, ${cols.join(", ")}) VALUES ($${cols.length + 1}, $${cols.length + 2}, ${cols.map((_, i) => `$${i + 1}`).join(", ")})`, [...params, eid, ln!.n]);
  }

  await run("UPDATE enquiries SET enquiry_type=$2, jobwork_types=CASE WHEN $2='jobwork' THEN COALESCE(NULLIF($3,''), jobwork_types) ELSE jobwork_types END WHERE id=$1", [eid, work, kind]);
  if (roller) await registerRoller(roller);
  if (work === "jobwork" && kind) await registerWorkKind(kind);
  await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,$2,$3)", [eid, Number.isFinite(rollId) ? "Roll updated" : "Roll added", roller ?? ""]);
  redirect(`/enquiries/${eid}`);
}

/** A roller with a quotation line or a costing sheet on it is never removed from here. */
const inUse = async (rollId: number) => !!(await one("SELECT 1 AS x FROM quote_lines WHERE roll_id=$1 UNION ALL SELECT 1 FROM enquiry_costings WHERE roll_id=$1 LIMIT 1", [rollId]));
const note = (eid: number, action: string, detail: string) => run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,$2,$3)", [eid, action, detail]);

/** The rollers table of an enquiry, saved in one go. Only the columns on the table are changed; the old values of a changed or removed roller are kept in the activity log. */
export async function saveRollTable(f: FormData) {
  const eid = parseInt(String(f.get("enquiry_id")), 10);
  const e = Number.isFinite(eid) ? await one<{ t: string; k: string | null }>("SELECT enquiry_type AS t, jobwork_types AS k FROM enquiries WHERE id=$1", [eid]) : undefined;
  if (!e) redirect("/enquiries");
  const count = Math.min(200, parseInt(String(f.get("row_count") ?? "0"), 10) || 0);
  const kept: string[] = [], kinds: (string | null)[] = [];
  let changed = 0;
  for (let i = 0; i < count; i++) {
    const p = `t${i}_`;
    const rid = parseInt(String(f.get(p + "id") ?? ""), 10);
    const multi = (k: string) => txt(f, p + k)?.replace(/\r\n/g, "\n") ?? null;
    const now: Record<string, string | number | null> = {
      roll_type: txt(f, p + "roller"), job_kind: txt(f, p + "kind"), dia: numOf(f, p + "dia"), fl: numOf(f, p + "fl"), bearing_centre: numOf(f, p + "bearing_centre"),
      qty: Math.max(1, Math.round(numOf(f, p + "qty") ?? 1)), repair_work: multi("work"), other_spec: multi("spec"),
    };
    const old = Number.isFinite(rid) ? await one<Record<string, unknown>>("SELECT * FROM enquiry_rolls WHERE id=$1 AND enquiry_id=$2", [rid, eid]) : undefined;
    if (Number.isFinite(rid) && !old) continue;
    if (old && f.get(p + "remove") === "1") {
      if (await inUse(rid)) { kept.push(String(old.roll_type ?? "a roller")); continue; }
      await note(eid, "Roller removed", JSON.stringify(old));
      await run("DELETE FROM enquiry_rolls WHERE id=$1", [rid]);
      changed++; continue;
    }
    kinds.push(now.job_kind as string | null);
    const same = (a: unknown, b: unknown) => String(a ?? "").replace(/\r\n/g, "\n").trim() === String(b ?? "").trim();
    const diff = old ? Object.keys(now).filter((k) => !same(old[k], now[k])) : [];
    if (old && !diff.length) continue;
    if (!old && !now.roll_type && now.dia === null && now.fl === null && !now.repair_work && !now.other_spec) continue;
    const work = (old?.work_kind ? old.work_kind === "new_roll" : e.t === "new_roll") ? "new_roll" : "jobwork";
    const kind = String(now.job_kind ?? e.k ?? "");
    const all = { ...(old ?? {}), ...now };
    // what a person marked "not applicable" stays so; where a value came from is kept for the boxes that did not change
    const before = (old?.field_status as Record<string, string> | null) ?? {};
    const wasTier = tiers(work, String(old?.job_kind ?? e.k ?? ""));
    const manualNa = FIELDS.map((x) => x.key).filter((k) => before[k] === "na" && wasTier[k] !== "na" && (all as Record<string, unknown>)[k] == null);
    const status: Record<string, string> = { ...statusOf(work, kind, all as Partial<Record<FieldKey, unknown>>, manualNa) };
    for (const [k, v] of Object.entries(before)) if (k.startsWith("src:") && !diff.includes(k.slice(4))) status[k] = v;
    const cols = [...Object.keys(now), "field_status"], params = [...Object.values(now), JSON.stringify(status)];
    if (old) {
      await note(eid, "Roller updated", JSON.stringify({ id: rid, before: Object.fromEntries(diff.map((k) => [k, old[k]])) }));
      await run(`UPDATE enquiry_rolls SET ${cols.map((c, j) => `${c}=$${j + 1}`).join(", ")} WHERE id=$${cols.length + 1}`, [...params, rid]);
    } else {
      const ln = await one<{ n: number }>("SELECT COALESCE(max(line_no),0)::int+1 AS n FROM enquiry_rolls WHERE enquiry_id=$1", [eid]);
      await run(`INSERT INTO enquiry_rolls (enquiry_id, line_no, ${cols.join(", ")}) VALUES ($${cols.length + 1}, $${cols.length + 2}, ${cols.map((_, j) => `$${j + 1}`).join(", ")})`, [...params, eid, ln!.n]);
      await note(eid, "Roller added", String(now.roll_type ?? ""));
    }
    if (now.roll_type) await registerRoller(String(now.roll_type));
    changed++;
  }
  const all = joinKinds(kinds);
  if (e.t === "jobwork" && all) { await run("UPDATE enquiries SET jobwork_types=COALESCE(NULLIF(jobwork_types,''),$2) WHERE id=$1", [eid, all]); await registerWorkKind(all); }
  if (changed) await note(eid, "Rollers saved", `${changed} line(s) changed`);
  revalidatePath("/", "layout");
  redirect(`/enquiries/${eid}` + (kept.length ? "?rollmsg=" + encodeURIComponent(`Not removed: ${kept.join(", ")} already has a quotation or a costing sheet.`) : ""));
}

/** "Use the table from the mail": the roller lines become the rows of the client's table. The old lines are kept in the activity log. */
export async function rollsFromMailTable(f: FormData) {
  const eid = parseInt(String(f.get("enquiry_id")), 10);
  if (!Number.isFinite(eid)) redirect("/enquiries");
  const back = (msg: string): never => redirect(`/enquiries/${eid}?rollmsg=` + encodeURIComponent(msg));
  const table = await tableRollsOf(eid);
  if (!table.length) back("No roller table was found in the mail.");
  const old = await query<Record<string, unknown> & { id: number }>("SELECT * FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no, id", [eid]);
  for (const r of old) if (await inUse(r.id)) back("These rollers already have a quotation or a costing sheet, so they are not replaced. Change them in the table instead.");
  if (old.length) await note(eid, "Rollers before reading the mail table", JSON.stringify(old));
  const n = await insertTableRolls(eid, table);
  for (const r of old) await run("DELETE FROM enquiry_rolls WHERE id=$1", [r.id]);
  await run("UPDATE enquiry_rolls x SET line_no=n.rn FROM (SELECT id, row_number() OVER (ORDER BY line_no, id)::int AS rn FROM enquiry_rolls WHERE enquiry_id=$1) n WHERE x.id=n.id", [eid]);
  await note(eid, "Rolls read from the table in the mail", `${n} roll line(s)`);
  revalidatePath("/", "layout");
  redirect(`/enquiries/${eid}`);
}
