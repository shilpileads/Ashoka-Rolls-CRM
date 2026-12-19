// READ-ONLY. Compares every sales invoice and receipt in the three Tally exports (data/tally-sync/*-FULL and GHAZIABAD) with what the app holds. Writes nothing.
// @ts-nocheck
import fs from "fs";
import path from "path";
import { getDb } from "../src/lib/db";
const root = "C:/AshokaRolls/data/tally-sync";
const tag = (x: string, t: string) => { const m = new RegExp("<" + t + "(?:\\s[^>]*)?>([\\s\\S]*?)</" + t + ">").exec(x); return m ? m[1].trim() : ""; };
const num = (s: string) => { const n = parseFloat(String(s).replace(/[^0-9.\-]/g, "")); return Number.isFinite(n) ? n : 0; };
(async () => {
  const db = await getDb(); const q = async (s: string, p: any[] = []) => (await db.query(s, p)).rows;
  const cols = (await q("SELECT column_name c FROM information_schema.columns WHERE table_name='invoices'")).map((r) => r.c);
  console.log("invoices columns:", cols.join(", "));
  const have = new Set((await q("SELECT tally_guid g FROM invoices WHERE tally_guid IS NOT NULL")).map((r) => r.g));
  const havePay = new Set((await q("SELECT tally_guid g FROM payments WHERE tally_guid IS NOT NULL")).map((r) => String(r.g).split("#")[0]));
  console.log("app: invoices with a Tally id", have.size, "| payments with a Tally id", havePay.size);
  const tot = (await q("SELECT count(*) n, count(*) FILTER (WHERE tally_guid IS NOT NULL) t FROM invoices"))[0];
  console.log("app invoices total", tot.n, "of which from Tally", tot.t);
  const pt = (await q("SELECT count(*) n, count(*) FILTER (WHERE tally_guid IS NOT NULL) t, count(*) FILTER (WHERE invoice_id IS NOT NULL) l FROM payments"))[0];
  console.log("app payments total", pt.n, "from Tally", pt.t, "linked to an invoice", pt.l);
  const seen = new Set<string>(); const sum: any = {};
  for (const [loc, folder] of [["AHM", "AHM-CURRENT-FULL"], ["OLD", "AHM-OLD-FULL"], ["GZB", "GHAZIABAD"]]) {
    const dir = path.join(root, folder); const f = fs.readdirSync(dir).find((x) => /vouchers_FY_ALL\.xml$/.test(x))!;
    const t = fs.readFileSync(path.join(dir, f), "utf8");
    const s = { sales: 0, salesInApp: 0, salesMissing: 0, missingSample: [] as string[], missingAmt: 0, withRef: 0, rec: 0, recInApp: 0, recMissing: 0, cancelled: 0 };
    for (const m of t.matchAll(/<VOUCHER[\s>][\s\S]*?<\/VOUCHER>/g)) {
      const x = m[0]; const guid = tag(x, "GUID"); if (!guid || seen.has(guid)) continue; seen.add(guid);
      const type = tag(x, "VOUCHERTYPENAME");
      if (/<ISCANCELLED[^>]*>Yes/.test(x) || /<ISOPTIONAL[^>]*>Yes/.test(x) || /<ISDELETED[^>]*>Yes/.test(x)) { if (/^sale|^receipt/i.test(type)) s.cancelled++; continue; }
      const amount = Math.abs(num(/<AMOUNT[^>]*>([^<]*)</.exec(x)?.[1] ?? "0"));
      if (/^sale/i.test(type) && tag(x, "PARTYLEDGERNAME") && amount > 0) {
        s.sales++; if (tag(x, "REFERENCE")) s.withRef++;
        if (have.has(guid)) s.salesInApp++; else { s.salesMissing++; s.missingAmt += amount; if (s.missingSample.length < 6) s.missingSample.push(`${tag(x, "VOUCHERNUMBER")} | ${tag(x, "PARTYLEDGERNAME")} | ${tag(x, "DATE")} | ${amount}`); }
      } else if (/^receipt/i.test(type) && tag(x, "PARTYLEDGERNAME")) {
        s.rec++; if (havePay.has(guid)) s.recInApp++; else s.recMissing++;
      }
    }
    sum[loc] = s;
  }
  console.log(JSON.stringify(sum, null, 1));
  process.exit(0);
})();
