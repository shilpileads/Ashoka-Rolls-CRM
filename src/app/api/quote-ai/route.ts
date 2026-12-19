import { actingUser } from "@/lib/session";
import { amendSpec, makeQuote, needsOf, quoteAiConfigured, specFromWords, specOfQuote, updateQuote, type QuoteSpec } from "@/lib/quoteAI";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** POST { text } makes a new quotation; POST { text, quoteId } changes that one. Answers { id, notes, created } or { error }. */
export async function POST(req: Request) {
  try {
    if (!quoteAiConfigured()) return Response.json({ error: "The AI key is not set (ANTHROPIC_API_KEY in .env.local)." }, { status: 400 });
    const { text = "", quoteId = null, spec: given = null } = (await req.json().catch(() => ({}))) as { text?: string; quoteId?: number | null; spec?: QuoteSpec | null };
    if (text.trim().length < 3) return Response.json({ error: "Type what the quotation is for." }, { status: 400 });
    const uid = (await actingUser()).me?.id ?? null;
    let spec: QuoteSpec;
    if (given) spec = await amendSpec(given, text);
    else if (quoteId) { const cur = await specOfQuote(quoteId); if (!cur) return Response.json({ error: "Quotation not found." }, { status: 404 }); spec = await amendSpec(cur, text); }
    else spec = await specFromWords(text);
    const needs = await needsOf(spec);
    if (needs.length) return Response.json({ needs, spec });
    return Response.json(quoteId ? await updateQuote(quoteId, spec) : await makeQuote(spec, uid));
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Something went wrong." }, { status: 500 });
  }
}
