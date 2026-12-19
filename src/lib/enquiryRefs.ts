/** The RFQ / reference numbers in a subject ("RFQ - C260001470", "D2G-26-023.002", "SV00006872"): the same reference on two enquiries of one company means the same enquiry.
 *  Our own numbers, dates, years, phone numbers and e-mail addresses are never references. */
export function refTokens(text: string): string[] {
  const out = new Set<string>();
  for (const m of (text ?? "").matchAll(/[A-Za-z0-9][A-Za-z0-9\-\/._]{5,}/g)) {
    const t = m[0].replace(/[.\-_/]+$/, "");
    if (t.length < 6 || (t.match(/\d/g) ?? []).length < 4) continue;
    if (/^(ARLLP|AR\/ENQ|NR-|JW-|TLY|MAIL\/)/i.test(t)) continue;                                   // our own numbers
    if (/^\d{4}-\d{2}(-\d{2})?$/.test(t) || /^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(t)) continue;   // dates, financial years
    if (/^\+?\d{10,}$/.test(t)) continue;                                                           // phone numbers
    out.add(t);
  }
  return [...out].slice(0, 4);
}
