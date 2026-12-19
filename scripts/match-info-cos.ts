// Dry run (default): which info@-only companies are really an existing company under another spelling?  --apply merges them.
import fs from "node:fs";
import { getDb } from "../src/lib/db";
const STOP = new Set(["m","s","ms","for","behalf","of","a","company","co","pvt","private","ltd","limited","llp","india","the","and","mills","mill","industries","industry","unit","from","on","fri","mon","tue","wed","thu","sat","sun","greetings"]);
const key = (n: string) => n.toLowerCase().replace(/&amp;/g, "&").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w && !STOP.has(w) && !/^\d+$/.test(w));
(async () => {
  const db = await getDb();
  const apply = process.argv.includes("--apply");
  const cos = (await db.query<{ id: number; name: string; info_only: boolean; in_tally: boolean }>(
    `SELECT c.id, c.name, c.in_tally, (EXISTS (SELECT 1 FROM emails m WHERE m.client_id=c.id AND m.mailbox='info') AND NOT EXISTS (SELECT 1 FROM emails m WHERE m.client_id=c.id AND COALESCE(m.mailbox,'marketing')<>'info')) AS info_only
     FROM clients c WHERE NOT c.hidden ORDER BY c.id`)).rows;
  const old = cos.filter((c) => !c.info_only).map((c) => ({ ...c, k: key(c.name) })).filter((c) => c.k.length);
  const pairs: { from: number; to: number; fromName: string; toName: string }[] = [];
  for (const c of cos.filter((x) => x.info_only)) {
    const k = key(c.name); if (!k.length) continue;
    let best: (typeof old)[number] | null = null, score = 0;
    for (const o of old) {
      const inter = k.filter((w) => o.k.includes(w)).length;
      const s = inter / Math.max(k.length, o.k.length);
      const full = inter === Math.min(k.length, o.k.length) && inter >= 1 && (inter >= 2 || k.length === 1 && o.k.length === 1);
      const sc = full ? Math.max(s, 0.75) : s;
      if (sc > score) { score = sc; best = o; }
    }
    if (best && score >= 0.75) pairs.push({ from: c.id, to: best.id, fromName: c.name, toName: best.name });
  }
  console.log(`${cos.filter((x) => x.info_only).length} info@-only companies; ${pairs.length} match an existing company`);
  for (const p of pairs) console.log(`${p.fromName}  ->  ${p.toName}`);
  if (apply) {
    fs.writeFileSync("../data/info-company-merge-undo.json", JSON.stringify(pairs));
    for (const p of pairs) {
      for (const t of ["enquiries", "emails", "contacts", "documents"]) { try { await db.query(`UPDATE ${t} SET client_id=$1 WHERE client_id=$2`, [p.to, p.from]); } catch { /* table without client_id */ } }
      await db.query("UPDATE clients SET hidden=true, manual_hidden=true WHERE id=$1", [p.from]);
    }
    console.log("merged");
  }
  process.exit(0);
})();
