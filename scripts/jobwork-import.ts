// Loads the jobwork roller sheet (DATA tab of "ROLL PENDING DATA LIST") into jobcards / rollers / dispatches. Repeatable: it replaces what an earlier run of this script loaded.
//   npx tsx scripts/jobwork-import.ts "C:/Users/shilp/Downloads/NEW UPDATED ROLL PENDING DATA LIST-2.xlsx" Ghaziabad
import ExcelJS from "exceljs";
import fs from "node:fs";
import { getDb } from "../src/lib/db";
import { normName } from "../src/lib/ingest/billing";
import { score } from "../src/lib/tally";

const [file, unit = "Ghaziabad"] = process.argv.slice(2);
if (!file) throw new Error("usage: jobwork-import.ts <xlsx> [unit]");

const text = (c: ExcelJS.Cell) => { const v: any = c.value; if (v == null) return ""; if (v instanceof Date) return v.toISOString().slice(0, 10); if (typeof v === "object") { if (v.richText) return v.richText.map((x: any) => x.text).join("").trim(); if (v.result !== undefined) return String(v.result instanceof Date ? v.result.toISOString().slice(0, 10) : v.result).trim(); return ""; } return String(v).trim(); };
const num = (s: string) => { const n = parseFloat(String(s).replace(/[^0-9.\-]/g, "")); return Number.isFinite(n) ? n : null; };
const iso = (c: ExcelJS.Cell): string | null => {
  const v: any = c.value; if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = text(c); if (!s) return null;
  const m = /(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s); if (!m) return null;
  let y = parseInt(m[3], 10); if (y < 100) y += 2000; else if (y < 1000) y += 2000; // "025" is a typed 2025
  const mo = parseInt(m[2], 10), d = parseInt(m[1], 10); if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
};

const ALIASES: [string, string][] = [["aanadeshwar", "^anandeshwar"], ["shuklambara", "^shuklambara"], ["k.r. pulp", "^k r pulp"], ["kailashidevi", "^kailashidevi"], ["solitare", "^solitaire"], ["kalra pak", "^kalra packing"], ["mahalaxmi craft", "^mahalaxmi.*craft"], ["dart paper", "^dart papers"]];
(async () => {
  const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(file);
  const ws = wb.getWorksheet("DATA")!;
  const db = await getDb();
  const clients = (await db.query<{ id: number; name: string; tally_name: string | null }>("SELECT id, name, tally_name FROM clients WHERE NOT hidden")).rows;
  const byKey = new Map<string, number>(); for (const c of clients) { byKey.set(normName(c.name), c.id); if (c.tally_name) byKey.set(normName(c.tally_name), c.id); }
  const cache = new Map<string, number | null>(); const unmatched = new Map<string, number>();
  const clientOf = (party: string) => {
    const k = normName(party); if (cache.has(k)) return cache.get(k)!;
    let id = byKey.get(k) ?? null;
    if (!id) { // spellings the sheet uses that no name rule can guess
      const low = party.toLowerCase();
      const alias = ALIASES.find(([frag]) => low.includes(frag));
      if (alias) id = clients.find((c) => new RegExp(alias[1], "i").test(c.name))?.id ?? null;
    }
    if (!id) { let best = 0; for (const c of clients) { const r = score(k, normName(c.name)); if ((r.grade === "exact" || r.grade === "strong") && r.s > best) { best = r.s; id = c.id; } } }
    cache.set(k, id); return id;
  };

  interface Row { job: string; chIn: string; date: string | null; party: string; roll: string; work: string; ini: number | null; fin: number | null; fl: number | null; qin: number; qout: number; camb: string; hrd: string; thk: string; rub: string; jr: string; chOut: string; outDate: string | null; remark: string }
  const rows: Row[] = [];
  ws.eachRow((row, i) => {
    if (i < 6) return;
    const g = (n: number) => text(row.getCell(n));
    const party = g(4); if (!party) return;
    const qin = num(g(10)) ?? 0; if (!qin && !g(5)) return;
    rows.push({ job: g(1), chIn: g(2), date: iso(row.getCell(3)), party, roll: g(5), work: g(6), ini: num(g(7)), fin: num(g(8)), fl: num(g(9)), qin: qin || 1, qout: num(g(11)) ?? 0, camb: g(12), hrd: g(13), thk: g(14), rub: g(15), jr: g(16), chOut: g(17), outDate: iso(row.getCell(18)), remark: g(19) });
  });
  // the sheet's older "Sheet3" list has a few rollers that never reached the DATA tab: add those
  const have = new Set(rows.map((r) => `${normName(r.party)}|${r.job}`)); let fromS3 = 0;
  if (process.argv.includes("--with-sheet3")) wb.getWorksheet("Sheet3")?.eachRow((row, i) => {
    if (i < 2) return; const g = (n: number) => text(row.getCell(n)); const party = g(4); if (!party) return;
    const qin = num(g(10)) ?? 0; if (!qin && !g(5)) return; if (have.has(`${normName(party)}|${g(1)}`)) return;
    rows.push({ job: g(1), chIn: g(2), date: iso(row.getCell(3)), party, roll: g(5), work: g(6), ini: num(g(7)), fin: num(g(8)), fl: num(g(9)), qin: qin || 1, qout: num(g(11)) ?? 0, camb: g(12), hrd: g(13), thk: g(14), rub: g(15), jr: g(16), chOut: g(17), outDate: iso(row.getCell(18)), remark: g(19) }); fromS3++;
  });
  console.log(`${fromS3} more rollers taken from Sheet3`);
  console.log(`${rows.length} roller rows read`);

  await db.query("DELETE FROM jw_dispatches WHERE source='excel'");
  await db.query("DELETE FROM jobcards WHERE source='excel'");

  const cards = new Map<string, number>(); const dispatches = new Map<string, number>();
  let nCards = 0, nRollers = 0, nDisp = 0, nLines = 0, noClient = 0;
  for (const r of rows) {
    const cid = clientOf(r.party); if (!cid) { noClient++; unmatched.set(r.party, (unmatched.get(r.party) ?? 0) + 1); }
    const ck = `${normName(r.party)}|${r.chIn}|${r.date ?? ""}`;
    let jc = cards.get(ck);
    if (!jc) {
      jc = (await db.query<{ id: number }>("INSERT INTO jobcards (job_no, client_id, party_name, unit, challan_in_no, challan_in_date, received_on, source) VALUES ($1,$2,$3,$4,$5,$6,$6,'excel') RETURNING id", [null, cid, r.party, unit, r.chIn || null, r.date])).rows[0].id;
      cards.set(ck, jc); nCards++;
    }
    const ro = (await db.query<{ id: number }>(
      `INSERT INTO jobcard_rollers (jobcard_id, line_no, roller_job_no, roll_name, job_work, initial_dia, finish_dia, face_len, qty_in, camber, hardness, thickness, rubber_type, journal_repair, in_date, remark)
       VALUES ($1,(SELECT COALESCE(max(line_no),0)+1 FROM jobcard_rollers WHERE jobcard_id=$1),$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) RETURNING id`,
      [jc, r.job || null, r.roll || null, r.work || null, r.ini, r.fin, r.fl, r.qin, r.camb || null, r.hrd || null, r.thk || null, r.rub || null, r.jr || null, r.date, r.remark || null])).rows[0].id;
    nRollers++;
    if (r.qout > 0) {
      const dn = r.chOut || "(challan out not recorded)"; const dk = `${normName(r.party)}|${dn}|${r.chOut ? "" : r.outDate ?? ""}`;
      let d = dispatches.get(dk);
      if (!d) { d = (await db.query<{ id: number }>("INSERT INTO jw_dispatches (challan_out_no, out_date, client_id, party_name, source) VALUES ($1,$2,$3,$4,'excel') RETURNING id", [dn, r.outDate, cid, r.party])).rows[0].id; dispatches.set(dk, d); nDisp++; }
      await db.query("INSERT INTO jw_dispatch_lines (dispatch_id, roller_id, qty_out) VALUES ($1,$2,$3)", [d, ro, Math.min(r.qout, r.qin)]); nLines++;
    }
  }
  const tot = (await db.query<{ i: number; o: number }>("SELECT COALESCE(sum(qty_in),0)::int i, COALESCE((SELECT sum(qty_out) FROM jw_dispatch_lines),0)::int o FROM jobcard_rollers")).rows[0];
  console.log(`job cards ${nCards}, rollers ${nRollers}, outgoing challans ${nDisp}, dispatch lines ${nLines}`);
  console.log(`total in ${tot.i}, out ${tot.o}, pending ${tot.i - tot.o}`);
  console.log(`rows with no matched company: ${noClient} (${unmatched.size} party names)`);
  fs.writeFileSync("../data/jobwork-unmatched.txt", [...unmatched].sort((a, b) => b[1] - a[1]).map(([p, n]) => `${n}\t${p}`).join("\n"));
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
