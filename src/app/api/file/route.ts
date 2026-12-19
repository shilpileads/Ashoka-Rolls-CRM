import fs from "node:fs";
import path from "node:path";
import { safeAttachmentPath } from "@/lib/files";

export const dynamic = "force-dynamic";

const TYPES: Record<string, string> = {
  ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".bmp": "image/bmp", ".tif": "image/tiff", ".tiff": "image/tiff", ".ppt": "application/vnd.ms-powerpoint", ".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation", ".rtf": "application/rtf",
  ".txt": "text/plain; charset=utf-8", ".csv": "text/csv; charset=utf-8",
  ".doc": "application/msword", ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ".xls": "application/vnd.ms-excel", ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

// Serves a saved email attachment. Restricted to the data/attachments folder.
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams.get("p");
  const safe = p ? safeAttachmentPath(p) : null;
  if (!safe || !fs.existsSync(safe) || !fs.statSync(safe).isFile()) return new Response("Not found", { status: 404 });
  const ext = path.extname(safe).toLowerCase();
  const name = path.basename(safe).replace(/^(?:[0-9a-f]{8}|m[0-9a-z]{7})_/, "");
  const body = fs.readFileSync(safe);
  const ours = ext === ".html" && /[\\/](receipts[\\/]receipt|tally-invoices[\\/]inv)-\d+\.html$/.test(safe); // the receipt copies the app made itself
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": ours ? "text/html; charset=utf-8" : TYPES[ext] ?? "application/octet-stream",
      "Content-Disposition": `${new URL(req.url).searchParams.get("dl") === "1" ? "attachment" : "inline"}; filename="${name.replace(/"/g, "")}"`,
      ...(ours ? { "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'" } : {}),
    },
  });
}
