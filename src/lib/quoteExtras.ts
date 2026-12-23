// Free editing of the quotation: its own opening and closing sentences, text blocks added anywhere, and Option A / B labels on lines (two prices for the same roller, never added together).
// Everything is optional: a quotation without any of it prints exactly as before.
import { run } from "./db";

let ready: Promise<unknown> | null = null;
export function ensureQuoteExtras(): Promise<unknown> {
  return (ready ??= (async () => {
    await run("ALTER TABLE quotes ADD COLUMN IF NOT EXISTS intro_text text");
    await run("ALTER TABLE quotes ADD COLUMN IF NOT EXISTS closing_text text");
    await run("ALTER TABLE quotes ADD COLUMN IF NOT EXISTS free_blocks text");
    await run("ALTER TABLE quotes ADD COLUMN IF NOT EXISTS more_sales text");
    await run("ALTER TABLE quote_lines ADD COLUMN IF NOT EXISTS option_label text");
    await run("ALTER TABLE quotes ADD COLUMN IF NOT EXISTS currency text");       // 'USD', or empty for rupees
    await run("ALTER TABLE quotes ADD COLUMN IF NOT EXISTS fx_rate numeric");     // rupees for 1 USD
    await run("ALTER TABLE quote_lines ADD COLUMN IF NOT EXISTS fx_price numeric"); // the price each in USD
    await run("ALTER TABLE quotes ADD COLUMN IF NOT EXISTS mail_note text");      // the whole text the "email to the client" draft starts with, when it has to differ from the usual one
  })().catch((e) => { ready = null; throw e; }));
}

/** Saves the extras of a quotation that was just written: the sentences, the free text blocks, and the option label of each line (by line number). */
export async function saveQuoteExtras(quoteId: number, f: FormData, lines: { option?: string; fx_price?: number | null }[]) {
  await ensureQuoteExtras();
  const g = (k: string) => { const v = f.get(k); return v == null ? "" : String(v).trim(); };
  await run("UPDATE quotes SET intro_text=$2, closing_text=$3, free_blocks=$4, more_sales=$5 WHERE id=$1", [quoteId, g("intro_text") || null, g("closing_text") || null, g("free_blocks") || null, g("more_sales") || null]);
  if (f.has("currency")) await run("UPDATE quotes SET currency=$2, fx_rate=$3 WHERE id=$1", [quoteId, g("currency") === "USD" ? "USD" : null, g("currency") === "USD" ? Number(g("fx_rate")) || null : null]);
  let k = 1;
  for (const l of lines) {
    if (l.option && String(l.option).trim()) await run("UPDATE quote_lines SET option_label=$3 WHERE quote_id=$1 AND line_no=$2", [quoteId, k, String(l.option).trim().slice(0, 20)]);
    if (l.fx_price != null) await run("UPDATE quote_lines SET fx_price=$3 WHERE quote_id=$1 AND line_no=$2", [quoteId, k, l.fx_price]);
    k++;
  }
}
