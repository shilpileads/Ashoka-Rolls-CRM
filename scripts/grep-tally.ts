import ExcelJS from "exceljs";
import path from "node:path";
const dir = path.resolve(process.cwd(), "..", "data", "tally");
const files = ["AHEMDABAD EXPORT DEBOTR.xlsx", "AHEMDABAD LOCAL PARTY.xlsx", "EXPORT DEBTORS.xlsx", "LOCAL DEBTOR.xlsx"];
const terms = ["amar","sita","om paper","om shree","finor","piplaj","star paper","star kraft","saharanpur","sadguru","rac pap","prompt","gayatri","prakash","sapphire","printers house","naph","ronald"];
(async () => {
  for (const f of files) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.readFile(path.join(dir, f));
    for (const ws of wb.worksheets) {
      const names: string[] = [];
      ws.eachRow((row) => {
        const cells = [1, 2, 3, 4].map((i) => row.getCell(i).text?.trim() ?? "").filter((t) => t && !/^\d+$/.test(t));
        const v = cells.sort((a, b) => b.length - a.length)[0];
        if (v) names.push(v);
      });
      console.log(`\n${f} / ${ws.name}: ${ws.rowCount} rows, ${names.length} names; first 5: ${names.slice(0, 5).join(" | ")}`);
      const hits = names.filter((n) => terms.some((t) => n.toLowerCase().includes(t)));
      console.log("  hits:", hits.slice(0, 40).join(" ; "));
    }
  }
})();
