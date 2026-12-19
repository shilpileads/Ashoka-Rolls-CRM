import path from "node:path";

// Pulls plain text out of an attachment so it can be searched and classified.
// Images / scanned PDFs return "" (flagged for OCR later).
export async function extractText(filename: string, mime: string, buf: Buffer): Promise<string> {
  const ext = path.extname(filename).toLowerCase();
  try {
    if (ext === ".pdf" || mime === "application/pdf") {
      const { PDFParse } = await import("pdf-parse");
      const parser = new PDFParse({ data: new Uint8Array(buf) });
      const r = await parser.getText();
      await parser.destroy?.();
      return r.text.replace(/\u0000/g, "").trim();
    }
    if (ext === ".docx") {
      const mammoth = await import("mammoth");
      return (await mammoth.extractRawText({ buffer: buf })).value.trim();
    }
    if (ext === ".xlsx") {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf as unknown as ArrayBuffer);
      const out: string[] = [];
      wb.eachSheet((ws) => {
        out.push(`## ${ws.name}`);
        ws.eachRow((row) => out.push((row.values as unknown[]).slice(1).map((v) => (v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v))).join(" | ")));
      });
      return out.join("\n").slice(0, 60000);
    }
    if (ext === ".txt" || ext === ".csv" || mime.startsWith("text/")) return buf.toString("utf8").slice(0, 60000);
  } catch {
    return "";
  }
  return "";
}

export const kindFromFilename = (name: string): string => {
  const n = name.toLowerCase();
  if (/draw|dwg|\.dxf|sketch|gad|\bga\b/.test(n)) return "drawing";
  if (/quot|offer|arllp/.test(n)) return "quote";
  if (/\bpo\b|purchase|order|job/.test(n)) return "po";
  if (/proforma|\bpi\b/.test(n)) return "pi";
  if (/invoice|inv[-_ ]|challan|\bdc\b/.test(n)) return "invoice";
  return "other";
};
