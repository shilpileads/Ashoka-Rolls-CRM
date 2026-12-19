// Stores every open bill (who owes what, since when, how many days overdue) from the Tally exports in data/tally-sync, for the money dashboard.
// Replaces the previous list for that unit, so it is safe to run again. App STOPPED.
//   npx tsx scripts/tally-bills.ts          -> counts only
//   npx tsx scripts/tally-bills.ts --apply  -> writes
import fs from "node:fs";
import path from "node:path";
import { query, run } from "../src/lib/db";
import { normName } from "../src/lib/ingest/billing";

const APPLY = process.argv.includes("--apply");
const ROOT = path.resolve(process.cwd(), "..", "data", "tally-sync");
// one folder per Tally company; the "-FULL" folders hold the same bills as the plain ones
const SOURCES = [
  { dir: "AHM-CURRENT-FULL", unit: "Ahmedabad" },
  { dir: "GHAZIABAD", unit: "Ghaziabad" },
  { dir: "AHM-OLD-FULL", unit: "Ahmedabad (old company)" },
];
const MONTHS: Record<string, string> = { jan: "01", feb: "02", mar: "03", apr: "04", may: "05", jun: "06", jul: "07", aug: "08", sep: "09", oct: "10", nov: "11", dec: "12" };
const tag = (x: string, t: string) => new RegExp(`<${t}(?:\\s[^>]*)?>([\\s\\S]*?)</${t}>`).exec(x)?.[1].trim() ?? "";
const dt = (s: string) => { const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{2,4})$/.exec(s); if (!m) return null; const y = m[3].length === 2 ? "20" + m[3] : m[3]; return `${y}-${MONTHS[m[2].toLowerCase()]}-${m[1].padStart(2, "0")}`; };
const num = (s: string) => { const n = parseFloat(s.replace(/[^0-9.\-]/g, "")); return Number.isFinite(n) ? n : 0; };

(async () => {
  await run(`CREATE TABLE IF NOT EXISTS tally_bills (
    id serial PRIMARY KEY, unit text NOT NULL, party text NOT NULL, client_id int REFERENCES clients(id) ON DELETE SET NULL,
    bill_ref text, bill_date date, due_date date, pending double precision NOT NULL, overdue_days int, as_of date NOT NULL)`);
  await run("CREATE INDEX IF NOT EXISTS tally_bills_client ON tally_bills(client_id)");
  const clients = await query<{ id: number; name: string; tally_name: string | null; hidden: boolean }>("SELECT id, name, tally_name, hidden FROM clients");
  const byKey = new Map<string, number>();
  for (const c of clients) { if (c.hidden) continue; byKey.set(normName(c.name), c.id); if (c.tally_name) byKey.set(normName(c.tally_name), c.id); }
  for (const s of SOURCES) {
    const dir = path.join(ROOT, s.dir);
    const f = fs.existsSync(dir) ? fs.readdirSync(dir).find((x) => /__bills_receivable\.xml$/.test(x)) : undefined;
    if (!f) { console.log(`${s.dir}: no bills file`); continue; }
    const buf = fs.readFileSync(path.join(dir, f));
    const text = buf[0] === 0xff && buf[1] === 0xfe ? buf.toString("utf16le") : buf.toString("utf8");
    const asOf = fs.statSync(path.join(dir, f)).mtime.toISOString().slice(0, 10);
    const bills: { party: string; ref: string; date: string | null; due: string | null; pending: number; overdue: number }[] = [];
    for (const m of text.matchAll(/<BILLFIXED>[\s\S]*?<\/BILLFIXED>[\s\S]*?<BILLVCHQUALIFIER>[^<]*<\/BILLVCHQUALIFIER>/g)) {
      const x = m[0];
      const pending = Math.abs(num(tag(x, "BILLCL")));
      if (!pending) continue;
      bills.push({ party: tag(x, "BILLPARTY"), ref: tag(x, "BILLREF"), date: dt(tag(x, "BILLDATE")), due: dt(tag(x, "BILLDUE")), pending, overdue: Math.round(num(tag(x, "BILLOVERDUE"))) });
    }
    const matched = bills.filter((b) => byKey.has(normName(b.party))).length;
    console.log(`${s.dir} (${s.unit}, as of ${asOf}): ${bills.length} open bills, total ${Math.round(bills.reduce((t, b) => t + b.pending, 0)).toLocaleString("en-IN")}, matched to a company ${matched}`);
    if (!APPLY) continue;
    await run("DELETE FROM tally_bills WHERE unit=$1", [s.unit]);
    for (const b of bills)
      await run("INSERT INTO tally_bills (unit, party, client_id, bill_ref, bill_date, due_date, pending, overdue_days, as_of) VALUES ($1,$2,$3,$4,$5::date,$6::date,$7,$8,$9::date)",
        [s.unit, b.party, byKey.get(normName(b.party)) ?? null, b.ref, b.date, b.due, b.pending, b.overdue, asOf]);
  }
  process.exit(0);
})();
