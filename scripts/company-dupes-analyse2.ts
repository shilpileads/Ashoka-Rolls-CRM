// READ-ONLY v2: duplicates by NAME only (same name after dropping Pvt/Ltd/LLP/punctuation and plurals), plus near-misses (1-2 letters apart) listed separately for a human to decide.
// @ts-nocheck
import fs from "node:fs";
import { getDb } from "../src/lib/db";
const LEGAL = new Set(["pvt", "private", "ltd", "limited", "llp", "company", "co", "corp", "corporation", "p", "the", "ms", "m", "s", "and", "inc", "pte", "llc", "gmbh", "india"]);
const stem = (w: string) => w.replace(/(s|es)$/, "");
const norm = (n: string) => n.toLowerCase().replace(/&/g, " and ").replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w && !LEGAL.has(w)).map(stem).join(" ");
const paren = (n: string) => ((n.toLowerCase().match(/\(([^)]*)\)/g) ?? []).join(" ")).replace(/[()]/g, "").trim();
const lev = (a: string, b: string) => { const m = a.length, n = b.length; if (Math.abs(m - n) > 2) return 9; const d = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]); for (let j = 1; j <= n; j++) d[0][j] = j; for (let i = 1; i <= m; i++) for (let j = 1; j <= n; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); return d[m][n]; };
(async () => {
  const db = await getDb(); const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  const cl = await q(`SELECT c.id, c.name, COALESCE(c.in_tally,false) in_tally, c.gst_no, c.market_type,
     (SELECT count(*) FROM enquiries e WHERE e.client_id=c.id)::int enq, (SELECT count(*) FROM purchase_orders p JOIN enquiries e ON e.id=p.enquiry_id WHERE e.client_id=c.id)::int pos,
     (SELECT count(*) FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=c.id)::int invs, (SELECT count(*) FROM emails m WHERE m.client_id=c.id)::int mails
     FROM clients c WHERE NOT c.hidden AND NOT COALESCE(c.not_a_company,false)`);
  const by = new Map<string, any[]>(); for (const c of cl) { const k = norm(c.name); if (k) (by.get(k) ?? by.set(k, []).get(k)!).push(c); }
  const exact = [...by.values()].filter((g) => g.length > 1);
  // near-misses between different keys
  const keys = [...by.keys()]; const near: [any, any][] = [];
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) { const a = keys[i], b = keys[j]; if (a.length < 6 || b.length < 6) continue; if (lev(a, b) <= 2 && lev(a, b) > 0 && a.split(" ")[0] === b.split(" ")[0]) near.push([by.get(a)![0], by.get(b)![0]]); }
  const line = (m: any) => `#${m.id} ${m.name} [${m.in_tally ? "Tally" : "lead"} ${m.enq}e/${m.pos}po/${m.invs}i/${m.mails}m${m.gst_no ? " GST" + m.gst_no.slice(0, 2) : ""}${m.market_type === "Export" ? " export" : ""}]`;
  console.log("EXACT-NAME groups:", exact.length, "| near-miss pairs:", near.length);
  for (const g of exact) console.log(g.map(line).join("\n") + "\n--");
  console.log("NEAR MISSES:\n" + near.map(([a, b]) => line(a) + "   ~   " + line(b)).join("\n"));
  console.log("\nSTAR 1731 + 284 detail:", JSON.stringify(await q("SELECT c.id, c.name, (SELECT string_agg(DISTINCT email, ',') FROM contacts WHERE client_id=c.id) emails, (SELECT string_agg(DISTINCT left(subject,40), ' / ') FROM emails WHERE client_id=c.id) subj FROM clients c WHERE c.id IN (1731,284,343)")));
  fs.writeFileSync("../data/company-dupes-v2-2026-11-05.json", JSON.stringify({ exact: exact.map((g) => g.map((m) => m.id)), near: near.map(([a, b]) => [a.id, b.id]) }));
  process.exit(0);
})();
