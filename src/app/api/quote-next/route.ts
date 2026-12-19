import { one } from "@/lib/db";
import { fmtQuoteNo, fmtQuoteNoQ, nextQuoteNumber } from "@/lib/quoteNo";

export const dynamic = "force-dynamic";

/** GET ?prefix=ARLLP/CODE/FY/M -> the next number in that series, and the last one used. */
export async function GET(req: Request) {
  const prefix = new URL(req.url).searchParams.get("prefix")?.trim() ?? "";
  if (!/^ARLLP\/[^/]+\/\d{4}-\d{2}\/M$/.test(prefix)) return Response.json({ n: null });
  const n = await nextQuoteNumber(new Date(), prefix);
  const last = n > 1 ? fmtQuoteNo(prefix, n - 1) : null;
  const who = last ? await one<{ name: string; d: string }>("SELECT c.name, q.quote_date::text AS d FROM quotes q JOIN enquiries e ON e.id=q.enquiry_id JOIN clients c ON c.id=e.client_id WHERE lower(regexp_replace(q.quote_no, '-q$', '', 'i'))=lower($1) ORDER BY q.revision DESC LIMIT 1", [last]) : undefined;
  return Response.json({ n, next: fmtQuoteNoQ(prefix, n), last, lastWho: who ? `${who.name}, ${who.d}` : null });
}
