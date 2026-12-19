// Every party row from the four Tally sheets, with duplicates marked (same company once spelling/punctuation is ignored).
import ExcelJS from "exceljs";
import fs from "node:fs";
import path from "node:path";
import { TALLY_DIR } from "../src/lib/tally";
import { normName } from "../src/lib/ingest/billing";
(async () => {
  const rows: { file: string; sheet: string; no: string; name: string; key: string; unit: string; market: string }[] = [];
  for (const f of fs.readdirSync(TALLY_DIR).filter((x) => /\.xlsx$/i.test(x))) {
    const wb = new ExcelJS.Workbook(); await wb.xlsx.readFile(path.join(TALLY_DIR, f));
    for (const ws of wb.worksheets) {
      ws.eachRow((row) => {
        const v1 = String(row.getCell(1).value ?? "").trim(), v2 = String(row.getCell(2).value ?? "").trim();
        if (/^\d+$/.test(v1) && v2) rows.push({ file: f.replace(/\.xlsx$/i, ""), sheet: ws.name, no: v1, name: v2, key: normName(v2), unit: /ahm?e?d|ahemd/i.test(f) ? "Ahmedabad" : "Ghaziabad", market: /export/i.test(f) ? "Export" : "Domestic" });
      });
    }
  }
  const first = new Map<string, number>();
  const out = new ExcelJS.Workbook(); const ws = out.addWorksheet("Tally parties");
  ws.columns = [{ header: "#", width: 6 }, { header: "Party name (as in Tally)", width: 52 }, { header: "From sheet", width: 26 }, { header: "Unit", width: 12 }, { header: "Market", width: 11 }, { header: "Status", width: 28 }, { header: "Same as row #", width: 14 }];
  let uniq = 0;
  rows.forEach((r, i) => {
    const n = i + 1; const f = first.get(r.key);
    if (f === undefined) { first.set(r.key, n); uniq++; }
    ws.addRow([n, r.name, r.file, r.unit, r.market, f === undefined ? "Unique" : "Duplicate", f === undefined ? "" : f]);
  });
  ws.getRow(1).font = { bold: true }; ws.views = [{ state: "frozen", ySplit: 1 }]; ws.autoFilter = "A1:G1";
  ws.eachRow((row, i) => { if (i > 1 && row.getCell(6).value === "Duplicate") row.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFDE2E2" } }; }); });
  const dst = path.resolve(process.cwd(), "..", "data", "Tally-clients-527.xlsx");
  await out.xlsx.writeFile(dst);
  console.log(`rows ${rows.length}, unique ${uniq}, duplicates ${rows.length - uniq} -> ${dst}`);
})();
