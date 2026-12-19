import ExcelJS from "exceljs";
import path from "node:path";
(async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path.resolve(process.cwd(), "..", "data", "master.xlsx"));
  const ws = wb.getWorksheet("Enquiry Journey")!;
  const txt = (v: unknown) => String((v as { text?: string })?.text ?? v ?? "").trim();
  const band = (ws.getRow(2).values as unknown[]).map(txt);
  const head = (ws.getRow(3).values as unknown[]).map(txt);
  let cur = "";
  const groups: Record<string, string[]> = {};
  for (let i = 1; i < head.length; i++) {
    if (band[i] && band[i] !== cur) cur = band[i];
    (groups[cur] ??= []).push(`${i}:${head[i]}`);
  }
  for (const [g, cols] of Object.entries(groups)) console.log(`\n## ${g}\n  ${cols.join(" | ")}`);
})();
