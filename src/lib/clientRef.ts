// The CLIENT's own number for a request (their RFQ / enquiry / indent number) - never our own numbering.
// Clients write them differently, and some write none, so this is only a way to tell one request from another.
const STRIP = /^\s*((re|fwd?|fw)\s*:\s*)+/i;

/** Identifier tokens found in a subject: RFQ strings, "ABC/ENQ/2026-27/0318" style numbers, long digit strings. */
export function refTokens(subject: string | null | undefined): string[] {
  const s = (subject ?? "").replace(STRIP, "").replace(/(re|fwd?)\s*:\s*/gi, " ");
  const out: string[] = [];
  const push = (t: string | undefined) => { const v = t?.trim().replace(/[\s_#-]+$/, ""); if (v && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v); };
  for (const m of s.matchAll(/\bRFQ\s*[#_-]*\s*([0-9][0-9A-Za-z-]{4,})/gi)) push("RFQ " + m[1]);
  for (const m of s.matchAll(/\b[A-Z]{2,8}\/[A-Z]{2,8}\/\d{4}-\d{2}\/\d+\b/g)) push(m[0]);
  for (const m of s.matchAll(/(?<![\d.\/-])(\d{7,10})(?![\d])/g)) push(m[1]);
  return out.slice(0, 3);
}
export const refLabel = (subject: string | null | undefined) => refTokens(subject).join(" · ") || null;
/** The digit/code part only, for matching mails to enquiries. */
export const refKeys = (subject: string | null | undefined) =>
  refTokens(subject).map((t) => t.replace(/^RFQ\s+/i, "").toLowerCase());
