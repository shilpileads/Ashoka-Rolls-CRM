import { amendSpec, quoteAiConfigured, type QuoteSpec } from "@/lib/quoteAI";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** POST { spec, instruction } -> the quotation spec with only the asked change made. Nothing is saved: the form updates itself from it. */
export async function POST(req: Request) {
  try {
    if (!quoteAiConfigured()) return Response.json({ error: "The AI key is not set (ANTHROPIC_API_KEY in .env.local)." }, { status: 400 });
    const { spec, instruction = "" } = (await req.json().catch(() => ({}))) as { spec?: QuoteSpec; instruction?: string };
    if (!spec || instruction.trim().length < 4) return Response.json({ error: "Type what you want changed." }, { status: 400 });
    return Response.json({ spec: await amendSpec(spec, instruction) });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Something went wrong." }, { status: 500 });
  }
}
