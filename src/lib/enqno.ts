/** Enquiry numbers made up when the old master sheet was imported (LEG-00514 ...) mean nothing to anyone: they are never shown. Real numbers stay. */
export const shortQuoteNo = (n: string | null | undefined): string => { const p = String(n ?? "").split("/"); const last = p.pop() ?? ""; return /^\d{2}-\d{2}$/.test(last) && p.length ? p.pop()! : last; };
export const shownNo = (n: string | number | null | undefined): string => (n != null && !/^LEG-/i.test(String(n)) ? String(n) : "");
