// The lines of a quotation in the currency it is written in.
// quote_lines.unit_price is always rupees, so totals and reports add up; a USD quotation keeps the dollar figure beside it.
import { query } from "./db";
import { ensureQuoteExtras } from "./quoteExtras";

export interface PrintLine { line_no: number; description: string; qty: number; unit_price: number; option_label: string | null; usd: boolean }

/** A text row ("OPTION A", "OR") has no quantity and no price: it is a heading, not work. */
export const isTextRow = (l: { qty: number; unit_price: number }) => Number(l.qty) === 0 && Number(l.unit_price) === 0;
export type WorkLine = PrintLine & { heading: string | null };
/** Only the real lines (with a quantity and a price), each with the heading row just above it, if there is one: for messages, never for the printed quotation. */
export async function printWork(quoteId: number): Promise<WorkLine[]> {
  const out: WorkLine[] = []; let head: string | null = null;
  for (const l of await printLines(quoteId)) {
    if (isTextRow(l)) { head = l.description.replace(/\s+/g, " ").trim(); continue; }
    out.push({ ...l, heading: head ?? l.option_label ?? null }); head = null;
  }
  return out;
}

export async function printLines(quoteId: number): Promise<PrintLine[]> {
  await ensureQuoteExtras();
  return query<PrintLine>(
    `SELECT l.line_no, l.description, l.qty::float8 AS qty, l.option_label, COALESCE(q.currency='USD', false) AS usd,
            (CASE WHEN q.currency='USD' THEN COALESCE(l.fx_price, round((l.unit_price / NULLIF(q.fx_rate,0))::numeric, 2), 0) ELSE l.unit_price END)::float8 AS unit_price
     FROM quote_lines l JOIN quotes q ON q.id=l.quote_id WHERE l.quote_id=$1 ORDER BY l.line_no`, [quoteId]);
}
