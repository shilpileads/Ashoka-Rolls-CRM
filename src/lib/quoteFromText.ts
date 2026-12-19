/** What a sent Ashoka quotation says in its own words (addressee, terms), read from the text of its PDF. Used to open an imported quotation for revision with the right wording. */
export interface QuoteHead { name: string | null; place: string | null; validity: string | null; delivery: string | null; rate: string | null; payment: string | null; gst: string | null; attn: string | null }

const clean = (v: string | undefined | null) => (v ?? "").replace(/\s+/g, " ").trim().replace(/[\s,.]+$/, "") || null;

export function parseQuoteHead(text: string): QuoteHead {
  const t = text.replace(/\r/g, "");
  let name: string | null = null, place: string | null = null;
  const head = /(?:^|\n)\s*Quotation\s*\n([\s\S]*?)\n\s*Quotation No/i.exec(t)?.[1];
  if (head) {
    const rows = head.split("\n").map((x) => x.trim()).filter(Boolean);
    const attn = rows.findIndex((r) => /^kind attn/i.test(r));
    const body = attn >= 0 ? rows.slice(0, attn) : rows;
    name = clean((body[0] ?? "").replace(/^\s*m\/?s\.?\s*/i, ""));
    place = clean(body.slice(1).join(" ").replace(/[()]/g, " "));
    // our own letterhead lines are never the addressee
    if (name && /ghaziabad|ahmedabad|manufacturers|works\s*\(|head office|e-?mail|gst no|ashoka rolls|plot no/i.test(name)) { name = null; place = null; }
  }
  const stop = "(?=\n\s*(?:Validity|Delivery|Rate|Payment|GST|Taxes)\s*:|\n\s*We appreciate|\n\s*Thanks|$)";
  const term = (k: string) => clean(new RegExp("\n\s*" + k + "\s*:\s*([\s\S]*?)" + stop, "i").exec(t)?.[1]);
  return { name, place, validity: term("Validity"), delivery: term("Delivery"), rate: term("Rate"), payment: term("Payment"), gst: term("GST"), attn: clean(/Kind Attn\.?\s*:?\s*([^\n]+)/i.exec(t)?.[1]) };
}
