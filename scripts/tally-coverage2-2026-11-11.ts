// READ-ONLY. Who the Tally invoices/receipts missing from the app belong to, and which invoice fields are empty. Writes nothing.
// @ts-nocheck
import fs from "fs";
import path from "path";
import { getDb } from "../src/lib/db";
const root = "C:/AshokaRolls/data/tally-sync";
const tag = (x: string, t: string) => { const m = new RegExp("<" + t + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + t + ">").exec(x); return m ? m[1].trim() : ""; };
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  console.log(JSON.stringify((await q(`SELECT count(*) n, count(*) FILTER (WHERE challan_ref IS NOT NULL AND challan_ref<>'') challan, count(*) FILTER (WHERE gst_pct IS NOT NULL) gst, count(*) FILTER (WHERE place_of_supply IS NOT NULL AND place_of_supply<>'') pos, count(*) FILTER (WHERE settled IS NOT NULL) settled, count(*) FILTER (WHERE open_amount IS NOT NULL) openamt, count(*) FILTER (WHERE unit_id IS NOT NULL) unit FROM invoices WHERE tally_guid IS NOT NULL`))[0]));
  console.log("invoice_lines for tally invoices:", JSON.stringify((await q("SELECT count(DISTINCT l.invoice_id) n FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id WHERE i.tally_guid IS NOT NULL"))[0]));
  console.log("settled values:", JSON.stringify(await q("SELECT settled, count(*) n FROM invoices WHERE tally_guid IS NOT NULL GROUP BY 1")));
  const have = new Set((await q("SELECT tally_guid g FROM invoices WHERE tally_guid IS NOT NULL")).map((r) => r.g));
  const haveNo = new Set((await q("SELECT lower(i.invoice_no)||'|'||i.amount::text k FROM invoices i")).map((r) => r.k));
  const byParty: Record<string, { n: number; amt: number; inAppByNo: number }> = {};
  const seen = new Set<string>();
  for (const [loc, folder] of [["AHM", "AHM-CURRENT-FULL"], ["OLD", "AHM-OLD-FULL"], ["GZB", "GHAZIABAD"]]) {
    const dir = path.join(root, folder); const f = fs.readdirSync(dir).find((x) => /vouchers_FY_ALL\.xml$/.test(x))!;
    const t = fs.readFileSync(path.join(dir, f), "utf8");
    for (const m of t.matchAll(/<VOUCHER[\s>][\s\S]*?<\/VOUCHER>/g)) {
      const x = m[0]; const guid = tag(x, "GUID"); if (!guid || seen.has(guid)) continue; seen.add(guid);
      if (!/^sale/i.test(tag(x, "VOUCHERTYPENAME")) || /<ISCANCELLED[^>]*>Yes|<ISOPTIONAL[^>]*>Yes|<ISDELETED[^>]*>Yes/.test(x)) continue;
      const party = tag(x, "PARTYLEDGERNAME"); const amount = Math.abs(parseFloat(/<AMOUNT[^>]*>([^<]*)</.exec(x)?.[1] ?? "0"));
      if (!party || !(amount > 0) || have.has(guid)) continue;
      const k = loc + " | " + party; const b = (byParty[k] ||= { n: 0, amt: 0, inAppByNo: 0 }); b.n++; b.amt += amount;
      if (haveNo.has(tag(x, "VOUCHERNUMBER").toLowerCase() + "|" + String(amount))) b.inAppByNo++;
    }
  }
  const rows = Object.entries(byParty).sort((a, b) => b[1].n - a[1].n);
  console.log("missing invoices by party:", rows.length, "parties");
  for (const [k, v] of rows.slice(0, 45)) console.log(String(v.n).padStart(3), "| Rs", Math.round(v.amt), "| already in app under another id:", v.inAppByNo, "|", k);
  process.exit(0);
})();
