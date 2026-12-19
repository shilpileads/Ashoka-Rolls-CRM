import path from "node:path";

export const ATT_DIR = path.resolve(process.cwd(), "..", "data", "attachments");

/** Turns whatever is stored for a document (Drive/Gmail link or a saved local file) into a URL the browser can open. */
export function docHref(url: string | null | undefined): string | null {
  if (!url) return null;
  if (/^https?:\/\//i.test(url) || url.startsWith("/")) return url;
  let p = url;
  if (/^file:\/\//i.test(p)) p = decodeURIComponent(p.replace(/^file:\/+/i, ""));
  if (/^[A-Za-z]:[\\/]/.test(p) || /^[A-Za-z]:\//.test(p)) return `/api/file?p=${encodeURIComponent(p)}`;
  return null;
}

/** Only files inside data/attachments may be served. */
export function safeAttachmentPath(p: string): string | null {
  const resolved = path.resolve(p);
  const root = ATT_DIR.toLowerCase() + path.sep;
  return resolved.toLowerCase().startsWith(root) ? resolved : null;
}

export const DOC_LABEL: Record<string, string> = {
  enquiry: "Enquiry", drawing: "Drawings", quote: "Quotations", po: "Purchase orders", challan: "Challans", pi: "Proforma invoices", invoice: "Invoices", other: "Other",
};
export const DOC_ORDER = ["enquiry", "drawing", "quote", "po", "challan", "pi", "invoice", "other"];
