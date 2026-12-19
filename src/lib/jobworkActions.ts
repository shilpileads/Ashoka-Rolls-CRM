"use server";
import fs from "node:fs";
import path from "node:path";
import { redirect } from "next/navigation";
import { one, query, run } from "./db";
import { nextJobNo } from "./jobNo";

const s = (f: FormData, k: string) => { const v = f.get(k); return typeof v === "string" ? v.trim() : ""; };
const n = (f: FormData, k: string) => { const v = parseFloat(s(f, k).replace(/,/g, "")); return Number.isFinite(v) ? v : null; };
const d = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const back = (path: string, err: string): never => redirect(`${path}${path.includes("?") ? "&" : "?"}err=${encodeURIComponent(err)}`);

/** Finds the company from what was typed or picked: "082 · Uma Kraft Paper Pvt Ltd", a party code, or a name. */
async function resolveParty(text: string): Promise<{ id: number; name: string } | null> {
  const t = text.replace(/^\s*[A-Za-z0-9\-]+\s·\s/, "").trim();
  const code = /^\s*([A-Za-z0-9\-]+)\s·/.exec(text)?.[1];
  if (code) { const r = await one<{ id: number; name: string }>("SELECT id, name FROM clients WHERE party_code=$1 AND NOT hidden LIMIT 1", [code]); if (r) return r; }
  return (await one<{ id: number; name: string }>("SELECT id, name FROM clients WHERE lower(name)=lower($1) AND NOT hidden ORDER BY in_tally DESC LIMIT 1", [t])) ?? null;
}

/** Rollers received on a challan: one job card, one row per roller. */
export async function saveJobcard(f: FormData) {
  const unit = s(f, "unit") || "Ghaziabad";
  const from = new URLSearchParams(Object.entries({ enquiry: s(f, "enquiry_id"), party: s(f, "party") }).filter(([, v]) => v)).toString();
  const here = `/jobwork/new${from ? `?${from}` : ""}`;
  const party = await resolveParty(s(f, "party"));
  if (!party) return back(here, "Pick the company from the list. If it is not there, add the company first.");
  const received = d(s(f, "received_on")) ?? new Date().toISOString().slice(0, 10);
  const challan = s(f, "challan_in_no"); if (!challan) return back(here, "Enter the challan number the rollers came on.");
  const count = parseInt(s(f, "lines"), 10) || 0;
  const rollers: Record<string, unknown>[] = [];
  for (let i = 0; i < count; i++) {
    const name = s(f, `l${i}_name`); if (!name) continue;
    rollers.push({ name, work: s(f, `l${i}_work`), ini: n(f, `l${i}_ini`), fin: n(f, `l${i}_fin`), fl: n(f, `l${i}_fl`), qty: Math.max(1, Math.round(n(f, `l${i}_qty`) ?? 1)),
      camber: s(f, `l${i}_camber`), hard: s(f, `l${i}_hard`), thk: s(f, `l${i}_thk`), rubber: s(f, `l${i}_rubber`), jr: s(f, `l${i}_jr`), job: s(f, `l${i}_job`), remark: s(f, `l${i}_remark`) });
  }
  if (!rollers.length) return back(here, "Add at least one roller.");
  const code = s(f, "party_code");
  if (code) await run("UPDATE clients SET party_code=$2 WHERE id=$1 AND (party_code IS NULL OR party_code='')", [party.id, code]);
  // job card number: next one in the financial year, unless one was typed
  let jobNo = s(f, "job_no");
  if (!jobNo) jobNo = await nextJobNo(received);
  const jc = await one<{ id: number }>(
    `INSERT INTO jobcards (job_no, client_id, party_name, party_code, unit, challan_in_no, challan_in_date, received_on, po_ref, remarks, source, bearing_seat, enquiry_id)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'app',$11,$12) RETURNING id`,
    [jobNo, party.id, party.name, code || null, unit, challan, d(s(f, "challan_in_date")) ?? received, received, s(f, "po_ref") || null, s(f, "remarks") || null, s(f, "bearing_seat") || null, parseInt(s(f, "enquiry_id"), 10) || null]);
  // the challan copy, if one was added: saved under data/attachments/challan and listed as a document of the enquiry
  const file = f.get("challan_file");
  if (file && typeof file !== "string" && file.size > 0) {
    const dir = path.resolve(process.cwd(), "..", "data", "attachments", "challan");
    fs.mkdirSync(dir, { recursive: true });
    const safe = file.name.replace(/[^A-Za-z0-9._ -]/g, "_");
    const dest = path.join(dir, `${Date.now()}_${safe}`);
    fs.writeFileSync(dest, Buffer.from(await file.arrayBuffer()));
    await run("UPDATE jobcards SET file_url=$2 WHERE id=$1", [jc!.id, "file:///" + dest.split(path.sep).join("/")]);
    await run("INSERT INTO documents (enquiry_id, client_id, kind, name, url) VALUES ($1,$2,'challan',$3,$4)",
      [parseInt(s(f, "enquiry_id"), 10) || null, party.id, `Challan ${challan} - ${safe}`, "file:///" + dest.split(path.sep).join("/")]);
  }
  let ln = 0;
  for (const r of rollers) {
    ln++;
    await run(
      `INSERT INTO jobcard_rollers (jobcard_id, line_no, roller_job_no, roll_name, job_work, initial_dia, finish_dia, face_len, qty_in, camber, hardness, thickness, rubber_type, journal_repair, in_date, remark)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
      [jc!.id, ln, r.job || null, r.name, r.work || null, r.ini, r.fin, r.fl, r.qty, r.camber || null, r.hard || null, r.thk || null, r.rubber || null, r.jr || null, received, r.remark || null]);
  }
  redirect(`/jobwork/${party.id}?saved=${encodeURIComponent(jobNo)}`);
}

/** Rollers going out on one outgoing challan. Each ticked roller can send up to what is still inside. */
export async function saveDispatch(f: FormData) {
  const cid = parseInt(s(f, "client_id"), 10);
  const path = `/jobwork/dispatch?client=${cid}`;
  if (!Number.isFinite(cid)) return back("/jobwork/dispatch", "Pick a company first.");
  const no = s(f, "challan_out_no"); if (!no) return back(path, "Enter the outgoing challan number.");
  const outDate = d(s(f, "out_date")) ?? new Date().toISOString().slice(0, 10);
  const ids = [...f.keys()].filter((k) => /^pick_\d+$/.test(k)).map((k) => parseInt(k.slice(5), 10));
  if (!ids.length) return back(path, "Tick the rollers that are going out.");
  const rows = await query<{ id: number; pending: number }>(
    `SELECT ro.id, (ro.qty_in - COALESCE((SELECT sum(qty_out) FROM jw_dispatch_lines l WHERE l.roller_id=ro.id),0))::int AS pending
     FROM jobcard_rollers ro JOIN jobcards jc ON jc.id=ro.jobcard_id WHERE jc.client_id=$1 AND ro.id = ANY($2::int[])`, [cid, ids]);
  const co = await one<{ name: string }>("SELECT name FROM clients WHERE id=$1", [cid]);
  let disp = await one<{ id: number }>("SELECT id FROM jw_dispatches WHERE client_id=$1 AND challan_out_no=$2 LIMIT 1", [cid, no]);
  if (!disp) disp = await one<{ id: number }>("INSERT INTO jw_dispatches (challan_out_no, out_date, client_id, party_name, invoice_no, remarks, source) VALUES ($1,$2,$3,$4,$5,$6,'app') RETURNING id", [no, outDate, cid, co?.name ?? "", s(f, "invoice_no") || null, s(f, "remarks") || null]);
  let sent = 0;
  for (const r of rows) {
    const q = Math.min(r.pending, Math.max(1, Math.round(n(f, `qty_${r.id}`) ?? r.pending)));
    if (r.pending <= 0 || q <= 0) continue;
    await run("INSERT INTO jw_dispatch_lines (dispatch_id, roller_id, qty_out) VALUES ($1,$2,$3)", [disp!.id, r.id, q]); sent += q;
  }
  redirect(`/jobwork/${cid}?sent=${sent}&challan=${encodeURIComponent(no)}`);
}

/** The factory's own job card number, filled in (or emptied) on the company's jobwork page. The app never makes one up. */
export async function setJobCardNo(f: FormData) {
  const card = parseInt(s(f, "jobcard_id"), 10), cid = parseInt(s(f, "client_id"), 10);
  if (Number.isFinite(card) && Number.isFinite(cid)) await run("UPDATE jobcards SET job_no=$3 WHERE id=$1 AND client_id=$2", [card, cid, s(f, "job_no") || null]);
  redirect(`/jobwork/${cid}?show=all&open=${card}`);
}

/** The code Mohit uses for a company, so the name fills in from the code. */
export async function setPartyCode(f: FormData) {
  const id = parseInt(s(f, "client_id"), 10); const code = s(f, "party_code");
  if (Number.isFinite(id)) {
    if (code) { const used = await one<{ name: string }>("SELECT name FROM clients WHERE party_code=$1 AND id<>$2 LIMIT 1", [code, id]); if (used) return back(`/jobwork/${id}`, `Code ${code} is already used by ${used.name}.`); }
    await run("UPDATE clients SET party_code=$2 WHERE id=$1", [id, code || null]);
  }
  redirect(`/jobwork/${id}`);
}
