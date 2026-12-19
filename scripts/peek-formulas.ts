import ExcelJS from "exceljs";
const file = process.argv[2];
(async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  for (const ws of wb.worksheets) {
    console.log(`\n=== SHEET "${ws.name}"  rows=${ws.rowCount} cols=${ws.columnCount}`);
    let n = 0;
    ws.eachRow({ includeEmpty: false }, (row, r) => {
      if (n++ > 70) return;
      const cells: string[] = [];
      row.eachCell({ includeEmpty: false }, (cell, c) => {
        const v = cell.value as unknown;
        let t: string;
        if (v && typeof v === "object" && "formula" in (v as object)) t = `=${(v as { formula: string }).formula}  [${(v as { result?: unknown }).result ?? ""}]`;
        else if (v && typeof v === "object" && "richText" in (v as object)) t = (v as { richText: { text: string }[] }).richText.map((x) => x.text).join("");
        else t = String(v ?? "");
        if (t.trim()) cells.push(`${cell.address}: ${t.slice(0, 140)}`);
      });
      if (cells.length) console.log(cells.join(" | "));
    });
  }
})();
