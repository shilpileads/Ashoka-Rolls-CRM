/** What is typed in an advance box: rupees ("5,00,000") or a share of the grand total ("30%"). */
export function amountOf(v: string | null | undefined, grand: number): number {
  const s = String(v ?? "").replace(/,/g, "").trim(), x = parseFloat(s);
  if (!Number.isFinite(x) || x <= 0) return 0;
  return s.includes("%") ? Math.round(grand * x) / 100 : x; // to the paisa, so 100% leaves no balance
}
/** "30% advance", "Advance: 50 %", "40% along with PO" in the payment terms. */
export function advanceFromTerms(t: string): number | null {
  const m = /(\d{1,3})\s*%\s*(?:as\s+)?(?:advance|adv\b|along\s*with\s*(?:the\s*)?(?:p\.?o|order)|with\s*(?:the\s*)?(?:p\.?o|order))/i.exec(t) ?? /\badv(?:ance)?\b[^,.;%\d\n]{0,20}(\d{1,3})\s*%/i.exec(t);
  const n = m ? Number(m[1]) : 0;
  return n > 0 && n <= 100 ? n : null;
}

/** The line or two under a PI's Grand Total. Until money has actually come in, the PI is for the amount to be paid
 *  (never "balance 0" because 100% was asked in advance); once it has, what was received and what is left. */
export function payRows(grand: number, asked: number, got: number): [string, number][] {
  if (grand <= 0) return [];
  if (got > 0) return [["Advance Received", got], ["Balance Payment", grand - got]];
  const part = asked > 0 && asked < grand - 1;
  return [[part ? "Advance Payable Now" : "Amount Payable", part ? asked : grand]];
}
