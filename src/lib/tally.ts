// Maps the Tally debtor list (the 527 parties) onto the app's companies.
import fs from "node:fs";
import path from "node:path";
import ExcelJS from "exceljs";
import { getDb } from "./db";
import { normName } from "./ingest/billing";

export const TALLY_DIR = path.resolve(process.cwd(), "..", "data", "tally");

export interface Party { name: string; key: string; units: Set<string>; markets: Set<string> }

const GENERIC = new Set(["paper", "papers", "mill", "mills", "industries", "industry", "kraft", "board", "boards", "packaging", "enterprises", "enterprise",
  "corporation", "company", "co", "and", "of", "shri", "sri", "shree", "india", "indian", "traders", "trading", "pulp", "products", "product", "tissues", "tissue",
  "engineering", "engineers", "works", "international", "exports", "export", "group", "texprint", "printing", "press", "graphics", "print", "prints"]);

const tokens = (key: string) => key.split(" ").filter((t) => t.length > 1);
const distinct = (key: string) => tokens(key).filter((t) => !GENERIC.has(t));

function lev(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
export const compact = (key: string) => key.replace(/\s+/g, "");
const tokEq = (a: string, b: string) => a === b || (a.length >= 6 && b.length >= 6 && lev(a, b) <= 1);

export type Grade = "exact" | "strong" | "possible" | "none";
export function score(aKey: string, bKey: string): { s: number; grade: Grade } {
  if (!aKey || !bKey) return { s: 0, grade: "none" };
  if (aKey === bKey) return { s: 1, grade: "exact" };
  // same letters once spaces are ignored: "kraft paper" vs "kraftpaper"
  if (compact(aKey) === compact(bKey)) return { s: 0.99, grade: "strong" };
  const ca = compact(aKey), cb = compact(bKey);
  if (ca.length >= 10 && cb.length >= 10 && lev(ca, cb) <= 2) return { s: 0.9, grade: "possible" };
  const A = distinct(aKey), B = distinct(bKey);
  if (A.length === 0 || B.length === 0) return { s: 0, grade: "none" };
  const inter = A.filter((a) => B.some((b) => tokEq(a, b))).length;
  const union = A.length + B.length - inter;
  const jac = inter / union;
  const small = A.length <= B.length ? A : B, large = A.length <= B.length ? B : A;
  const contained = small.every((s) => large.some((l) => tokEq(s, l)));
  // all distinctive words agree (typo-tolerant), or the shorter name is fully inside the longer one
  if (jac === 1) return { s: 0.97, grade: "strong" };
  if (contained && small.length >= 2) return { s: 0.9, grade: "strong" };
  if (contained && small.length === 1 && small[0].length >= 6 && large.length <= 3) return { s: 0.8, grade: "possible" };
  if (jac >= 0.5 && inter >= 1) return { s: 0.5 + jac / 2 * 0.3, grade: "possible" };
  return { s: jac, grade: "none" };
}

function unitMarket(file: string, title: string): { unit: string; market: string } {
  const t = `${file} ${title}`.toLowerCase();
  const unit = /ahm?e?d|ahemd/.test(t) ? "Ahmedabad" : "Ghaziabad";
  const market = /export/.test(t) ? "Export" : "Domestic";
  return { unit, market };
}

export async function loadParties(dir = TALLY_DIR): Promise<Party[]> {
  const map = new Map<string, Party>();
  if (!fs.existsSync(dir)) return [];
  for (const f of fs.readdirSync(dir).filter((x) => /\.xlsx$/i.test(x))) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path.join(dir, f));
    for (const ws of wb.worksheets) {
      let title = "";
      ws.eachRow((row) => {
        const v1 = String(row.getCell(1).value ?? "").trim();
        const v2 = String(row.getCell(2).value ?? "").trim();
        if (!title && v1 && !v2) title = v1;
        if (/^\d+$/.test(v1) && v2) {
          const { unit, market } = unitMarket(f, title);
          const key = normName(v2);
          if (!key) return;
          const p = map.get(key) ?? { name: v2, key, units: new Set<string>(), markets: new Set<string>() };
          p.units.add(unit); p.markets.add(market);
          map.set(key, p);
        }
      });
    }
  }
  return [...map.values()];
}

export interface TallyReport { parties: number; exact: number; strong: number; created: number; suggestions: number; alreadyLinked: number; merged: number }

export async function mapTally(): Promise<TallyReport> {
  const db = await getDb();
  const parties = await loadParties();
  const clients = (await db.query<{ id: number; name: string; in_tally: boolean; tally_name: string | null }>("SELECT id, name, in_tally, tally_name FROM clients")).rows;
  const aliases = (await db.query<{ client_id: number; alias: string }>("SELECT client_id, alias FROM client_aliases")).rows;
  const names = new Map<number, string[]>();
  for (const c of clients) names.set(c.id, [normName(c.name)]);
  for (const a of aliases) names.get(a.client_id)?.push(normName(a.alias));

  const rep: TallyReport = { parties: parties.length, exact: 0, strong: 0, created: 0, suggestions: 0, alreadyLinked: 0, merged: 0 };
  const linkedParty = new Set(clients.filter((c) => c.in_tally && c.tally_name).map((c) => normName(c.tally_name!)));
  const used = new Set<number>(clients.filter((c) => c.in_tally).map((c) => c.id));
  for (const a of aliases) if (used.has(a.client_id)) linkedParty.add(normName(a.alias));

  // every possible pair, best first, so each company is used once
  type Pair = { p: Party; c: number; s: number; grade: Grade };
  const pairs: Pair[] = [];
  for (const p of parties) {
    if (linkedParty.has(p.key)) { rep.alreadyLinked++; continue; }
    for (const c of clients) {
      let best: { s: number; grade: Grade } = { s: 0, grade: "none" };
      for (const nm of names.get(c.id) ?? []) { const r = score(p.key, nm); if (r.s > best.s) best = r; }
      if (best.grade !== "none") pairs.push({ p, c: c.id, s: best.s, grade: best.grade });
    }
  }
  pairs.sort((a, b) => b.s - a.s);
  const assigned = new Map<string, Pair>();
  const possible = new Map<string, Pair[]>();
  for (const pr of pairs) {
    if (assigned.has(pr.p.key)) continue;
    if (pr.grade === "exact" || pr.grade === "strong") {
      if (used.has(pr.c)) continue;
      assigned.set(pr.p.key, pr);
      used.add(pr.c);
    } else {
      const arr = possible.get(pr.p.key) ?? [];
      if (arr.length < 3) arr.push(pr);
      possible.set(pr.p.key, arr);
    }
  }

  for (const p of parties) {
    if (linkedParty.has(p.key)) continue;
    const units = [...p.units].join(", ");
    const market = p.markets.has("Export") ? "Export" : "Domestic";
    const unit = [...p.units][0];
    const a = assigned.get(p.key);
    if (a) {
      await db.query(
        `UPDATE clients SET in_tally=true, tally_name=$2, tally_units=$3, tally_match=$4,
                serviced_from = COALESCE(NULLIF(serviced_from,''), $5), market_type = COALESCE(NULLIF(market_type,''), $6),
                customer_type = CASE WHEN customer_type IS NULL OR customer_type IN ('New Prospect') OR customer_type ILIKE '%not in tally%' THEN 'Existing Customer' ELSE customer_type END
         WHERE id=$1`, [a.c, p.name, units, a.grade === "exact" ? "exact" : "auto", unit, market]);
      if (a.grade === "exact") rep.exact++; else rep.strong++;
      continue;
    }
    // not in the app yet: add it from Tally so the 527 are all present
    const ex = (await db.query<{ id: number }>("SELECT id FROM clients WHERE lower(name)=lower($1)", [p.name])).rows[0];
    let cid = ex?.id;
    if (!cid) {
      cid = (await db.query<{ id: number }>(
        `INSERT INTO clients (name, serviced_from, market_type, customer_type, in_tally, tally_name, tally_units, tally_match)
         VALUES ($1,$2,$3,'Existing Customer',true,$1,$4,'created') RETURNING id`, [p.name, unit, market, units])).rows[0].id;
      rep.created++;
    } else {
      await db.query("UPDATE clients SET in_tally=true, tally_name=$2, tally_units=$3, tally_match='exact' WHERE id=$1", [cid, p.name, units]);
      rep.exact++;
    }
    for (const cand of possible.get(p.key) ?? []) {
      if (cand.c === cid) continue;
      await db.query(
        "INSERT INTO tally_suggestions (tally_client_id, candidate_client_id, score) VALUES ($1,$2,$3) ON CONFLICT (tally_client_id, candidate_client_id) DO NOTHING",
        [cid, cand.c, cand.s]);
      rep.suggestions++;
    }
  }
  // second pass: a company found only in emails / billing may be a Tally company under another spelling
  const inT = (await db.query<{ id: number; name: string }>("SELECT id, name FROM clients WHERE in_tally")).rows;
  const others = (await db.query<{ id: number; name: string }>("SELECT id, name FROM clients WHERE NOT in_tally")).rows;
  const inKeys = inT.map((t) => ({ id: t.id, key: normName(t.name) }));
  for (const o of others) {
    const ok = normName(o.name);
    let best: { id: number; s: number; grade: Grade; key: string } | null = null;
    for (const t of inKeys) {
      const r = score(ok, t.key);
      if (r.grade !== "none" && (!best || r.s > best.s)) best = { id: t.id, s: r.s, grade: r.grade, key: t.key };
    }
    if (!best) continue;
    if (compact(ok) === compact(best.key)) { await mergeClients(o.id, best.id); rep.merged++; continue; }
    await db.query(
      "INSERT INTO tally_suggestions (tally_client_id, candidate_client_id, score) VALUES ($1,$2,$3) ON CONFLICT (tally_client_id, candidate_client_id) DO NOTHING",
      [best.id, o.id, best.s]);
    rep.suggestions++;
  }
  return rep;
}

/** Folds one company record into another (same company, different spelling). */
export async function mergeClients(fromId: number, intoId: number) {
  if (fromId === intoId) return;
  const db = await getDb();
  await db.query("BEGIN");
  try {
    const from = (await db.query<{ name: string }>("SELECT name FROM clients WHERE id=$1", [fromId])).rows[0];
    if (!from) { await db.query("ROLLBACK"); return; }
    await db.query("UPDATE enquiries SET client_id=$2 WHERE client_id=$1", [fromId, intoId]);
    await db.query("UPDATE contacts SET client_id=$2 WHERE client_id=$1", [fromId, intoId]);
    await db.query("UPDATE emails SET client_id=$2 WHERE client_id=$1", [fromId, intoId]);
    await db.query("UPDATE documents SET client_id=$2 WHERE client_id=$1", [fromId, intoId]);
    await db.query("UPDATE jobcards SET client_id=$2 WHERE client_id=$1", [fromId, intoId]);
    await db.query("UPDATE jw_dispatches SET client_id=$2 WHERE client_id=$1", [fromId, intoId]);
    await db.query("DELETE FROM receivables r USING receivables k WHERE r.client_id=$1 AND k.client_id=$2 AND k.as_of=r.as_of", [fromId, intoId]);
    await db.query("UPDATE receivables SET client_id=$2 WHERE client_id=$1", [fromId, intoId]);
    await db.query("INSERT INTO client_aliases (client_id, alias) VALUES ($1,$2) ON CONFLICT DO NOTHING", [intoId, from.name]);
    await db.query("UPDATE client_aliases SET client_id=$2 WHERE client_id=$1 AND alias NOT IN (SELECT alias FROM client_aliases WHERE client_id=$2)", [fromId, intoId]);
    await db.query(
      `UPDATE clients t SET gst_no = COALESCE(NULLIF(t.gst_no,''), f.gst_no), address = COALESCE(NULLIF(t.address,''), f.address),
              city = COALESCE(NULLIF(t.city,''), f.city), state = COALESCE(NULLIF(t.state,''), f.state), industry = COALESCE(NULLIF(t.industry,''), f.industry)
       FROM clients f WHERE t.id=$2 AND f.id=$1`, [fromId, intoId]);
    await db.query("DELETE FROM clients WHERE id=$1", [fromId]);
    await db.query("COMMIT");
  } catch (e) {
    await db.query("ROLLBACK");
    throw e;
  }
}
