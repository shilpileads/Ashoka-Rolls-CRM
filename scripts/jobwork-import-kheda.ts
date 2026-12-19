// Loads the Ahmedabad (Kheda) jobwork tracker: its "working" sheet (one row per roller) and its "Party Code" sheet.
//   npx tsx scripts/jobwork-import-kheda.ts "<xlsx>"            -> dry run (counts and unmatched parties)
//   npx tsx scripts/jobwork-import-kheda.ts "<xlsx>" --apply    -> writes
import ExcelJS from "exceljs";
import fs from "node:fs";
import { getDb } from "../src/lib/db";
import { normName } from "../src/lib/ingest/billing";
import { score } from "../src/lib/tally";

const file = process.argv[2]; const apply = process.argv.includes("--apply");
if (!file) throw new Error("usage: jobwork-import-kheda.ts <xlsx> [--apply]");
const SRC = "excel-kheda";
const fuzzyLog: string[] = [];
function lev(a: string, b: string): number { if (a === b) return 0; const m = a.length, n = b.length; if (!m) return n; if (!n) return m; let prev = Array.from({ length: n + 1 }, (_, j) => j); for (let i = 1; i <= m; i++) { const cur = [i]; for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = cur; } return prev[n]; }

const val = (c: ExcelJS.Cell): unknown => { const v: any = c.value; if (v && typeof v === "object" && !(v instanceof Date)) { if (v.richText) return v.richText.map((x: any) => x.text).join(""); if ("result" in v) return v.result; return null; } return v; };
const txt = (c: ExcelJS.Cell) => { const v = val(c); if (v == null) return ""; if (v instanceof Date) return v.toISOString().slice(0, 10); return String(v).trim(); };
const num = (c: ExcelJS.Cell) => { const v = val(c); const n = typeof v === "number" ? v : parseFloat(String(v ?? "").replace(/[^0-9.\-]/g, "")); return Number.isFinite(n) ? n : null; };
const dte = (c: ExcelJS.Cell): string | null => { const v = val(c); if (v instanceof Date) return v.toISOString().slice(0, 10); const m = /(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(String(v ?? "")); if (!m) return null; let y = +m[3]; if (y < 100) y += 2000; return `${y}-${String(+m[2]).padStart(2, "0")}-${String(+m[1]).padStart(2, "0")}`; };

/** "BDR Press Roll - Grinding & Journal Fitting - 950 X 4100-23-11-21" -> roll, work, dia, length. */
function readRoll(t: string) {
  let s = t.replace(/\s*-?\s*\d{1,2}-\d{1,2}-\d{2,4}\s*$/, "").trim();
  let dia: number | null = null, fl: number | null = null;
  const m = /(\d+(?:\.\d+)?)\s*[xX]\s*(\d+(?:\.\d+)?)/.exec(s); if (m) { dia = +m[1]; fl = +m[2]; s = (s.slice(0, m.index) + " - " + s.slice(m.index + m[0].length)).replace(/\s*-\s*-\s*/g, " - "); }
  const parts = s.split(/\s+-\s*|\s*-\s+/).map((x) => x.trim()).filter(Boolean);
  return { roll: parts[0] ?? t, work: parts.slice(1).join(" · ") || null, dia, fl };
}

(async () => {
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(file);
  const db = await getDb();
  const clients = (await db.query<{ id: number; name: string; tally_name: string | null; party_code: string | null }>("SELECT id, name, tally_name, party_code FROM clients WHERE NOT hidden")).rows;
  const byKey = new Map<string, number>(); for (const c of clients) { byKey.set(normName(c.name), c.id); if (c.tally_name) byKey.set(normName(c.tally_name), c.id); }
  const fuzzy = (name: string): { id: number | null; maybe: string | null } => {
    const k = normName(name); const hit = byKey.get(k); if (hit) return { id: hit, maybe: null };
    let best: { id: number; s: number; g: string; n: string } | null = null;
    for (const c of clients) { const r = score(k, normName(c.name)); if ((r.grade === "strong" || r.grade === "exact") && (!best || r.s > best.s)) best = { id: c.id, s: r.s, g: r.grade, n: c.name }; }
    if (best) return { id: best.id, maybe: null };
    // spelling slips ("Papres", "Industris"): nearly the same letters once spaces and punctuation are ignored
    const ck = k.replace(/\s+/g, ""); const scored = clients.map((c) => { const cc = normName(c.name).replace(/\s+/g, ""); return { id: c.id, n: c.name, r: 1 - lev(ck, cc) / Math.max(ck.length, cc.length, 1) }; }).sort((a, b) => b.r - a.r);
    if (scored[0] && scored[0].r >= 0.84 && (!scored[1] || scored[0].r - scored[1].r >= 0.04)) { fuzzyLog.push(`${name}  ->  ${scored[0].n}  (${scored[0].r.toFixed(2)})`); return { id: scored[0].id, maybe: null }; }
    let p: { s: number; n: string } | null = null; for (const c of clients) { const r = score(k, normName(c.name)); if (r.grade === "possible" && (!p || r.s > p.s)) p = { s: r.s, n: c.name }; }
    return { id: null, maybe: p ? p.n : null };
  };

  // party codes
  const codes = new Map<string, string>(); const pc = wb.getWorksheet("Party Code")!;
  const pcRows: { code: string; rem: string }[] = [];
  pc.eachRow((row, i) => { if (i < 2) return; const code = txt(row.getCell(1)); const name = txt(row.getCell(2)); if (code && name && !codes.has(code)) { codes.set(code, name); pcRows.push({ code, rem: txt(row.getCell(7)) }); } }); // a few codes are listed twice (a "dead roll" block at the foot): the first row is the party, so only it counts
  const codeClient = new Map<string, number | null>(); const unmatched: string[] = []; const possible: string[] = [];
  for (const [code, name] of codes) { const r = fuzzy(name); codeClient.set(code, r.id); if (!r.id) { unmatched.push(`${code}\t${name}`); if (r.maybe) possible.push(`${name}  ~  ${r.maybe}`); } }
  console.log(`party codes: ${codes.size}; matched to a company ${[...codeClient.values()].filter(Boolean).length}; not matched ${unmatched.length}`);

  // rollers
  const ws = wb.getWorksheet("working")!;
  interface R { code: string; party: string; issue: string | null; job: string; chNo: string; chDate: string | null; roll: string; work: string | null; dia: number | null; fl: number | null; qin: number; qout: number; outDate: string | null; bill: string; workCol: string }
  const rows: R[] = [];
  ws.eachRow((row, i) => {
    if (i < 2) return; const code = txt(row.getCell(6)); const roll = txt(row.getCell(8)); const qin = num(row.getCell(11));
    if (!code || !roll) return;
    const rr = readRoll(roll);
    rows.push({ code, party: codes.get(code) ?? txt(row.getCell(7)), issue: dte(row.getCell(2)), job: txt(row.getCell(3)).replace(/^[!\s]+/, ""), chNo: txt(row.getCell(4)), chDate: dte(row.getCell(5)), roll: rr.roll, work: rr.work, dia: num(row.getCell(9)) ?? rr.dia, fl: num(row.getCell(10)) ?? rr.fl, qin: qin ?? 0, qout: num(row.getCell(14)) ?? 0, outDate: dte(row.getCell(13)), bill: txt(row.getCell(15)), workCol: txt(row.getCell(12)) });
  });
  const live = rows.length; const inT = rows.reduce((a, r) => a + r.qin, 0), outT = rows.reduce((a, r) => a + Math.min(r.qout, r.qin), 0);
  console.log(`roller rows ${live}; rollers in ${inT}, out ${outT}, pending ${inT - outT}`);
  const noClient = rows.filter((r) => !codeClient.get(r.code)); console.log(`rows whose party has no matching company: ${noClient.length} (${new Set(noClient.map((r) => r.code)).size} parties)`);
  fs.writeFileSync("../data/kheda-unmatched.txt", unmatched.join("\n") + "\n\nPOSSIBLE:\n" + possible.join("\n") + "\n\nMATCHED BY SPELLING:\n" + fuzzyLog.join("\n"));
  if (!apply) { console.log("dry run only. See data/kheda-unmatched.txt"); process.exit(0); }

  // companies that the sheet knows but the app does not: added as companies (leads), so each row has a home
  for (const [code, name] of codes) {
    if (codeClient.get(code)) continue;
    if (!rows.some((r) => r.code === code)) continue;
    const ex = await db.query<{ id: number }>("SELECT id FROM clients WHERE lower(name)=lower($1)", [name]);
    const id = ex.rows[0]?.id ?? (await db.query<{ id: number }>("INSERT INTO clients (name, serviced_from, market_type, customer_type, name_ok) VALUES ($1,'Ahmedabad','Domestic','Existing Customer',true) RETURNING id", [name])).rows[0].id;
    codeClient.set(code, id);
  }
  for (const [code, id] of codeClient) if (id) await db.query("UPDATE clients SET party_code=$2 WHERE id=$1 AND (party_code IS NULL OR party_code='' OR party_code=$2) AND NOT EXISTS (SELECT 1 FROM clients x WHERE x.party_code=$2 AND x.id<>$1)", [id, code]);

  await db.query("DELETE FROM jw_dispatches WHERE source=$1", [SRC]); await db.query("DELETE FROM jobcards WHERE source=$1", [SRC]);
  const cards = new Map<string, number>(); const disp = new Map<string, number>(); let nC = 0, nR = 0, nD = 0, linked = 0;
  const tallyInv = (await db.query<{ id: number; invoice_no: string; client_id: number }>("SELECT i.id, i.invoice_no, e.client_id FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE i.tally_guid IS NOT NULL AND i.invoice_no LIKE 'J/%'")).rows;
  for (const r of rows) {
    const cid = codeClient.get(r.code) ?? null;
    const ck = `${r.code}|${r.chNo}|${r.issue ?? ""}`;
    let jc = cards.get(ck);
    if (!jc) { jc = (await db.query<{ id: number }>("INSERT INTO jobcards (job_no, client_id, party_name, party_code, unit, challan_in_no, challan_in_date, received_on, source) VALUES ($1,$2,$3,$4,'Ahmedabad',$5,$6,$7,$8) RETURNING id", [null, cid, r.party, r.code, r.chNo || null, r.chDate ?? r.issue, r.issue, SRC])).rows[0].id; cards.set(ck, jc); nC++; }
    const ro = (await db.query<{ id: number }>(
      `INSERT INTO jobcard_rollers (jobcard_id, line_no, roller_job_no, roll_name, job_work, initial_dia, finish_dia, face_len, qty_in, in_date, remark)
       VALUES ($1,(SELECT COALESCE(max(line_no),0)+1 FROM jobcard_rollers WHERE jobcard_id=$1),$2,$3,$4,$5,NULL,$6,$7,$8,$9) RETURNING id`,
      [jc, r.job || null, r.roll, r.work ?? (r.workCol || null), r.dia, r.fl, r.qin, r.issue, (r.qin ? "" : "Quantity left blank in the sheet. ") + (r.workCol || "") || null])).rows[0].id; nR++;
    const q = Math.min(r.qout, r.qin); // a blank quantity in the sheet counts as nothing, exactly as the sheet itself adds it up
    if (q > 0) {
      const dk = `${r.code}|${r.outDate ?? ""}|${r.bill}`; let d = disp.get(dk);
      if (!d) {
        let invId: number | null = null, invNo: string | null = r.bill || null;
        if (r.bill && cid && r.outDate) { const fy = +r.outDate.slice(0, 4) - (+r.outDate.slice(5, 7) < 4 ? 1 : 0); const tag = `J/${String(fy).slice(2)}-${String(fy + 1).slice(2)}/`; const n = parseInt(r.bill.replace(/\D/g, ""), 10); const hit = tallyInv.find((t) => t.client_id === cid && t.invoice_no.startsWith(tag) && parseInt(t.invoice_no.slice(tag.length), 10) === n); if (hit) { invId = hit.id; invNo = hit.invoice_no; linked++; } }
        d = (await db.query<{ id: number }>("INSERT INTO jw_dispatches (challan_out_no, out_date, client_id, party_name, invoice_id, invoice_no, source) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id", [r.bill ? `Bill ${r.bill}` : "(challan out not recorded)", r.outDate, cid, r.party, invId, invNo, SRC])).rows[0].id; disp.set(dk, d); nD++;
      }
      await db.query("INSERT INTO jw_dispatch_lines (dispatch_id, roller_id, qty_out) VALUES ($1,$2,$3)", [d, ro, q]);
    }
  }
  console.log(`job cards ${nC}, rollers ${nR}, dispatches ${nD} (linked to a Tally invoice by bill number: ${linked})`);
  // Mohit's notes on a party (P CLOSED, DAD ROLL) and the contact people
  let nRem = 0, nCon = 0;
  pc.eachRow((row, i) => { void row; void i; });
  for (const row of pcRows) { const id = codeClient.get(row.code); if (id && row.rem) { await db.query("UPDATE clients SET jw_remark=$2 WHERE id=$1", [id, row.rem]); nRem++; } if (row.rem) await db.query("UPDATE jobcards SET jw_remark=$2 WHERE party_code=$1 AND source=$3", [row.code, row.rem, SRC]); }
  const s2 = wb.getWorksheet("Sheet2");
  if (s2) {
    const contacts: { code: string; name: string; phones: string[] }[] = [];
    s2.eachRow((row, i) => { if (i < 2) return; const code = String(parseInt(txt(row.getCell(1)), 10) || ""); const name = txt(row.getCell(3)); const phones = [...new Set([4, 5, 6].map((c) => txt(row.getCell(c))).filter(Boolean))]; if (code && (name || phones.length)) contacts.push({ code, name, phones }); });
    for (const c of contacts) {
      const cid = codeClient.get(c.code); if (!cid) continue;
      const ex = await db.query<{ id: number }>("SELECT id FROM contacts WHERE client_id=$1 AND (lower(name)=lower($2) OR phone ILIKE '%'||$3||'%') LIMIT 1", [cid, c.name || "~", c.phones[0] ?? "~"]);
      if (ex.rows[0]) { await db.query("UPDATE contacts SET phone=COALESCE(NULLIF(phone,''),$2) WHERE id=$1", [ex.rows[0].id, c.phones.join("; ") || null]); }
      else { await db.query("INSERT INTO contacts (client_id, name, phone, is_primary) VALUES ($1,$2,$3,false)", [cid, c.name || null, c.phones.join("; ") || null]); nCon++; }
    }
  }
  console.log(`party notes saved ${nRem}; contacts added ${nCon}`);
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
