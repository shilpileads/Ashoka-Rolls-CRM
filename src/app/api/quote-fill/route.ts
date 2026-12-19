import { quoteAiConfigured, specFromWords } from "@/lib/quoteAI";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** POST { text } -> what the AI read from the message, as a quotation spec. Nothing is saved: the form fills itself from it. */
export async function POST(req: Request) {
  try {
    if (!quoteAiConfigured()) return Response.json({ error: "The AI key is not set (ANTHROPIC_API_KEY in .env.local)." }, { status: 400 });
    const { text = "" } = (await req.json().catch(() => ({}))) as { text?: string };
    if (text.trim().length < 8) return Response.json({ error: "Type a little more." }, { status: 400 });
    return Response.json({ spec: await specFromWords(text) });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Something went wrong." }, { status: 500 });
  }
}
