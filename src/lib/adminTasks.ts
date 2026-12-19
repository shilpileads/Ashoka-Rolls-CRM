// One-off data jobs that run INSIDE the running app (so the app never has to be stopped for them): POST /api/admin/task { name, args } with the admin token.
// Add a job here as a function; it gets the app's own database connection through ./db. Every job must be safe to run twice and must say what it changed.
import fs from "node:fs";
import { query, run } from "./db";
import { loadTables, saveTableVersion } from "./costDash/store";

export type Task = (args: Record<string, unknown>) => Promise<unknown>;

export const TASKS: Record<string, Task> = {
  ping: async () => ({ ok: true, at: new Date().toISOString() }),

  /** "Served from" (Ahmedabad / Ghaziabad) taken from the unit most of the company's invoices actually come from (a clear majority; ties are left alone).
   *  { apply: true } changes the records and writes data/undo-servicedfrom-2026-11-16.json with the old values; without it only counts. */
  fixServicedFromByInvoices: async (a) => {
    const rows = await query<{ id: number; name: string; old: string | null; want: string }>(
      `WITH inv AS (SELECT e.client_id, i.unit_id, count(*)::int n FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE i.unit_id IN (1,2) GROUP BY 1,2),
            p AS (SELECT client_id, COALESCE(max(n) FILTER (WHERE unit_id=1),0) k, COALESCE(max(n) FILTER (WHERE unit_id=2),0) g FROM inv GROUP BY 1)
       SELECT c.id, c.name, c.serviced_from AS old, CASE WHEN p.g > p.k THEN 'Ghaziabad' ELSE 'Ahmedabad' END AS want
       FROM p JOIN clients c ON c.id=p.client_id WHERE NOT c.hidden AND p.g <> p.k
         AND c.serviced_from IS DISTINCT FROM (CASE WHEN p.g > p.k THEN 'Ghaziabad' ELSE 'Ahmedabad' END)`);
    // { ids: [..] } limits the change to those companies
    const only = Array.isArray(a.ids) ? (a.ids as unknown[]).map(Number) : null;
    if (only) rows.splice(0, rows.length, ...rows.filter((r) => only.includes(r.id)));
    if (a.apply === true) {
      fs.writeFileSync("C:/AshokaRolls/data/undo-servicedfrom-2026-11-16.json", JSON.stringify(rows.map((r) => ({ id: r.id, old: r.old }))));
      for (const r of rows) await run("UPDATE clients SET serviced_from=$2 WHERE id=$1", [r.id, r.want]);
    }
    const toG = rows.filter((r) => r.want === "Ghaziabad").length;
    return { applied: a.apply === true, to_ghaziabad: toG, to_ahmedabad: rows.length - toG, total: rows.length, sample: rows.slice(0, 8).map((r) => `${r.name}: ${r.old ?? "none"} -> ${r.want}`) };
  },

  /** Pipe thickness table: the 1200 row (pipe OD above 910 up to 1200) gets 60 mm instead of "ask Mohit". A new version of the table; old costings keep the version they were made with. */
  setPipeThickness1200: async () => {
    const { tables } = await loadTables();
    const row = tables.pipeThickness.find((r) => r.upTo === 1200);
    if (!row) return { changed: 0 };
    if (row.range === "60") return { changed: 0, note: "already 60" };
    const next = tables.pipeThickness.map((r) => (r.upTo === 1200 ? { ...r, range: "60" } : r));
    const v = await saveTableVersion("pipeThickness", next, null, "Pipe OD 910-1200: thickness 60 mm");
    return { changed: 1, version: v };
  },

  /** Twin enquiries (same company, same RFQ / reference number). Without { apply: true } only reports; with it the EMPTY twins are folded into the enquiry that holds the mails (each with a reverse record). */
  twinEnquiries: async (a) => {
    const { findTwins } = await import("./dupEnquiries");
    const twins = await findTwins();
    const empty = twins.filter((t) => t.dropEmpty), review = twins.filter((t) => !t.dropEmpty);
    const merged: unknown[] = [];
    if (a.apply === true) for (const t of empty) {
      try { merged.push(await (TASKS.mergeEnquiries as Task)({ from: t.drop, into: t.keep, drop_source_rolls: true })); } catch (e) { merged.push({ failed: t.drop, why: e instanceof Error ? e.message : "failed" }); }
    }
    return { applied: a.apply === true, empty_twins: empty.length, to_review: review.length, empty: empty.slice(0, 40), review: review.slice(0, 40), merged };
  },

  /** Folds one enquiry into another, with a reverse record: { from, into, drop_source_rolls }. Same as the Merge in the app, plus data/undo-merge-<from>-into-<into>.json. */
  mergeEnquiries: async (a) => {
    const from = Number(a.from), into = Number(a.into);
    if (!Number.isInteger(from) || !Number.isInteger(into) || from === into) throw new Error("from and into are needed");
    const { getDb } = await import("./db");
    const { mergeEnquiryRows } = await import("./enquiryMerge");
    const db = await getDb();
    const both = (await db.query<{ id: number; client_id: number }>("SELECT id, client_id FROM enquiries WHERE id = ANY($1::int[]) AND duplicate_of IS NULL", [[from, into]])).rows;
    if (both.length !== 2) throw new Error("one of the enquiries does not exist (or is already merged / in the Bin)");
    if (both[0].client_id !== both[1].client_id) throw new Error("they belong to different companies: not merged");
    await db.query("BEGIN");
    let undo;
    try { undo = await mergeEnquiryRows(db as never, from, into, { dropSourceRolls: a.drop_source_rolls === true }); await db.query("COMMIT"); } catch (e) { await db.query("ROLLBACK"); throw e; }
    fs.writeFileSync(`C:/AshokaRolls/data/undo-merge-${from}-into-${into}.json`, JSON.stringify(undo));
    const { clearCache } = await import("./cache");
    clearCache();
    return { merged: from, into, rolls_dropped: a.drop_source_rolls === true };
  },

  /** Moves a Gmail conversation from one enquiry to another and puts the (wrongly made) first one in the Bin: { thread_hex, from_enquiry, to_enquiry }.
   *  The mails and their attached files go to the target; the first enquiry is hidden (restorable from the Bin). Refuses unless the first enquiry holds nothing but this conversation. */
  moveThread: async (a) => {
    const hex = String(a.thread_hex ?? ""), from = Number(a.from_enquiry), to = Number(a.to_enquiry);
    if (!/^[0-9a-f]{8,}$/i.test(hex) || !Number.isInteger(from) || !Number.isInteger(to) || from === to) throw new Error("thread_hex, from_enquiry and to_enquiry are needed");
    const tgt = (await query<{ id: number }>("SELECT id FROM enquiries WHERE id=$1 AND duplicate_of IS NULL", [to]))[0];
    const src = (await query<{ id: number }>("SELECT id FROM enquiries WHERE id=$1 AND duplicate_of IS NULL", [from]))[0];
    if (!tgt || !src) throw new Error("one of the enquiries does not exist (or is in the Bin)");
    const other = (await query<{ n: number }>("SELECT count(*)::int AS n FROM emails WHERE enquiry_id=$1 AND thread_hex<>$2", [from, hex]))[0].n;
    const quotes = (await query<{ n: number }>("SELECT count(*)::int AS n FROM quotes WHERE enquiry_id=$1", [from]))[0].n;
    if (other || quotes) throw new Error(`the first enquiry also holds ${other} other mail(s) and ${quotes} quotation(s): not moved`);
    const ids = (await query<{ gmail_msg_id: string }>("SELECT gmail_msg_id FROM emails WHERE thread_hex=$1 AND enquiry_id=$2", [hex, from])).map((r) => r.gmail_msg_id);
    await run("UPDATE emails SET enquiry_id=$2, matched_by='linked by hand', inbox_status='handled' WHERE thread_hex=$1 AND enquiry_id=$3", [hex, to, from]);
    let docs = 0;
    if (ids.length) docs = (await query<{ id: number }>("UPDATE documents SET enquiry_id=$2 WHERE enquiry_id=$1 AND gmail_msg_id = ANY($3::text[]) RETURNING id", [from, to, ids])).length;
    await run("UPDATE enquiries SET duplicate_of=id, binned_at=now() WHERE id=$1", [from]);
    await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Mail filed as follow-up (moved from a duplicate enquiry)',$2)", [to, `${ids.length} mail(s), ${docs} file(s)`]);
    await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Moved to the bin','made by mistake: the mail belongs to an older enquiry')", [from]).catch(() => undefined);
    return { mails_moved: ids.length, files_moved: docs, binned: from, into: to };
  },

  /** Sets one user's phone: { name, phone } (the name must match exactly one active user). */
  setUserPhone: async (a) => {
    const name = String(a.name ?? "").trim(), phone = String(a.phone ?? "").trim();
    if (!name || !phone) throw new Error("name and phone are needed");
    const r = await query<{ id: number; name: string }>("UPDATE app_users SET phone=$2 WHERE active AND lower(name)=lower($1) RETURNING id, name", [name, phone]);
    if (r.length !== 1) throw new Error(`${r.length} users match "${name}"`);
    return { updated: r[0].name, phone };
  },

  /** Phones of the sales managers (printed on their quotations), only where none is set yet. */
  seedSalesPhones: async () => {
    const phones: [string, string][] = [["ashish", "+91 7428 703 068"], ["sinha", "+91 88515 61043"], ["manoj", "+91 79051 26582"], ["sumit", "+91 98996 36619"], ["anjani", "+91 98719 86810"]];
    let n = 0;
    for (const [key, ph] of phones) { const r = await query<{ id: number }>("UPDATE app_users SET phone=$2 WHERE role='sales' AND (phone IS NULL OR phone='') AND lower(name) LIKE '%' || $1 || '%' RETURNING id", [key, ph]); n += r.length; }
    return { updated: n };
  },

  /** Metal rates: adds the Cast iron rate for the HUB (Rs 90); the pipe, shaft and flange keep the Cast iron rate (115). A new version of the table. */
  addHubCastIronRate: async () => {
    const { tables } = await loadTables();
    if (tables.metalRates.some((r) => r.metal === "Cast iron hub")) return { changed: 0, note: "already there" };
    const v = await saveTableVersion("metalRates", [...tables.metalRates, { metal: "Cast iron hub" as const, rate: 90 }], null, "Cast iron rate for the hub: 90");
    return { changed: 1, version: v };
  },

  /** The costing rate card without "- Hard" / "- Soft" in the Size Press names (a new version of the table; old costings keep the version they were made with). */
  renameRateCardSizePress: async () => {
    const { tables } = await loadTables();
    let n = 0;
    const next = tables.rateCard.map((l) => { const r = l.roller.replace(/\s*-\s*(Hard|Soft)\s*$/i, ""); if (r !== l.roller) n++; return { ...l, roller: r }; });
    if (!n) return { changed: 0 };
    const v = await saveTableVersion("rateCard", next, null, "Size Press names without Hard / Soft");
    return { changed: n, version: v };
  },

  /** Files a Gmail conversation on an enquiry by hand: { thread_hex, enquiry_id }. Same as the "0 Follow-up" action when the app could not tell which enquiry it belongs to:
   *  the mails are linked, their attached files become the enquiry's documents, the mails count as handled. */
  linkThread: async (a) => {
    const hex = String(a.thread_hex ?? ""), enq = Number(a.enquiry_id);
    if (!/^[0-9a-f]{8,}$/i.test(hex) || !Number.isInteger(enq)) throw new Error("thread_hex and enquiry_id are needed");
    const e = (await query<{ id: number; client_id: number; client: string }>("SELECT e.id, e.client_id, c.name AS client FROM enquiries e JOIN clients c ON c.id=e.client_id WHERE e.id=$1 AND e.duplicate_of IS NULL", [enq]))[0];
    if (!e) throw new Error("that enquiry does not exist (or is in the Bin)");
    const linked = await query<{ gmail_msg_id: string; subject: string | null }>(
      "UPDATE emails SET enquiry_id=$2, client_id=COALESCE(client_id,$3), matched_by='linked by hand' WHERE thread_hex=$1 AND enquiry_id IS NULL RETURNING gmail_msg_id, subject", [hex, enq, e.client_id]);
    const all = await query<{ gmail_msg_id: string }>("SELECT gmail_msg_id FROM emails WHERE thread_hex=$1 AND enquiry_id=$2", [hex, enq]);
    const ids = all.map((m) => m.gmail_msg_id);
    if (ids.length) {
      await run(
        `INSERT INTO documents (enquiry_id, client_id, kind, name, url, gmail_msg_id)
         SELECT $1, $3, a.kind, a.filename, 'file:///' || replace(a.saved_path, '\\', '/'), a.email_key
         FROM email_attachments a
         WHERE a.email_key = ANY($2::text[]) AND a.saved_path IS NOT NULL AND (a.kind <> 'other' OR a.filename ~* '\\.(pdf|dwg|dxf|docx?|xlsx?)$' OR (a.filename ~* '\\.(jpe?g|png|tiff?)$' AND COALESCE(a.size,0) >= 40000 AND a.filename !~* '^(image\\d+|outlook|~)'))
           AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.enquiry_id=$1 AND d.url = 'file:///' || replace(a.saved_path, '\\', '/'))`, [enq, ids, e.client_id]);
      await run("UPDATE emails SET inbox_status='handled' WHERE thread_hex=$1 AND inbox_status IN ('new','triage','reply')", [hex]);
    }
    await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Mail filed as follow-up (linked by hand)',$2)", [enq, (linked[0]?.subject ?? "").slice(0, 120)]);
    return { enquiry: enq, client: e.client, mails_linked: linked.length, mails_on_enquiry: ids.length };
  },
  /** Puts an enquiry back the way it was: its work type, roller lines cleared of everything a drawing/reader added (the original sizes, quantity and coating stay), extra lines taken away, files taken off the enquiry (the files themselves are kept on disk).
   *  { enquiryId, type: "jobwork"|"new_roll", resetRolls: [roll ids], dropRolls: [roll ids], dropDocs: [document ids], apply }. Without apply it only reports. With apply it first writes data/undo-restore-<id>-2026-11-24.json. Safe to run twice. */
  restoreEnquiry: async (a) => {
    const id = Number(a.enquiryId);
    if (!Number.isInteger(id)) throw new Error("enquiryId needed");
    const type = a.type === "new_roll" ? "new_roll" : "jobwork";
    const nums = (x: unknown) => (Array.isArray(x) ? (x as unknown[]).map(Number).filter(Number.isInteger) : []);
    const reset = nums(a.resetRolls), drop = nums(a.dropRolls), docs = nums(a.dropDocs);
    const enq = await query<Record<string, unknown>>("SELECT * FROM enquiries WHERE id=$1", [id]);
    if (!enq[0]) throw new Error("enquiry not found");
    const rolls = await query<Record<string, unknown>>("SELECT * FROM enquiry_rolls WHERE enquiry_id=$1 AND id = ANY($2::int[])", [id, [...reset, ...drop]]);
    const drows = await query<Record<string, unknown>>("SELECT * FROM documents WHERE enquiry_id=$1 AND id = ANY($2::int[])", [id, docs]);
    // a line is only dropped when nothing is quoted or costed on it
    const blocked: number[] = [];
    for (const r of drop) {
      const u = await query("SELECT 1 FROM quote_lines WHERE roll_id=$1 UNION ALL SELECT 1 FROM enquiry_costings WHERE roll_id=$1 LIMIT 1", [r]);
      if (u.length) blocked.push(r);
    }
    const plan = { enquiryId: id, from: enq[0].enquiry_type, to: type, resetRolls: reset, dropRolls: drop.filter((r) => !blocked.includes(r)), blockedDrops: blocked, dropDocs: drows.map((d) => ({ id: d.id, name: d.name })) };
    if (a.apply !== true) return { applied: false, plan };
    fs.writeFileSync(`C:/AshokaRolls/data/undo-restore-${id}-2026-11-24.json`, JSON.stringify({ enquiry: enq[0], rolls, documents: drows }, null, 1));
    await run("UPDATE enquiries SET enquiry_type=$2 WHERE id=$1", [id, type]);
    if (reset.length) await run(
      `UPDATE enquiry_rolls SET drawing_no=NULL, drawing_link=NULL, other_spec=NULL, coating_thickness=NULL, hardness=NULL, drilling=NULL, shell_od=NULL, shell_thk=NULL, bearing_no=NULL, bearing_centre=NULL,
         shaft_od=NULL, shaft_len=NULL, dyn_balancing=NULL, oal=NULL, journal_lens=NULL, sleeve=NULL, construction=NULL, roll_material=NULL, shell_material=NULL, shaft_material=NULL, price_each=NULL,
         rate_sqcm=NULL, camber=NULL, id_mm=NULL, hub_od=NULL, journal_type=NULL, repair_work=NULL, field_status=NULL WHERE enquiry_id=$1 AND id = ANY($2::int[])`, [id, reset]);
    for (const r of plan.dropRolls) await run("DELETE FROM enquiry_rolls WHERE id=$1 AND enquiry_id=$2", [r, id]);
    if (docs.length) await run("DELETE FROM documents WHERE enquiry_id=$1 AND id = ANY($2::int[])", [id, docs]);
    await run("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Put back to the original enquiry',$2)", [id, `work type ${String(enq[0].enquiry_type)} → ${type}; ${reset.length} roller line(s) cleared back to size, quantity and coating; ${plan.dropRolls.length} extra line(s) and ${docs.length} file(s) taken off`.slice(0, 250)]);
    return { applied: true, plan };
  },
  /** Fills each company's state (and an address where none is saved) from its GST number, invoices, quotations and PI / quotation PDFs. { apply, limit, offset, pdf }: without apply it only reports. */
  fillStates: async (a) => (await import("./stateFill")).fillStates(a),
};
