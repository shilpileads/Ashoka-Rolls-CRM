import { ask, chatConfigured, type ChatMsg } from "@/lib/chat/ask";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET() {
  return Response.json({ configured: chatConfigured() });
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { messages?: ChatMsg[]; page?: string };
    const messages = (body.messages ?? []).filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string");
    if (!messages.length || messages[messages.length - 1].role !== "user") return Response.json({ error: "Ask a question first." }, { status: 400 });
    const out = await ask(messages, typeof body.page === "string" ? body.page : "");
    return Response.json(out);
  } catch (e) {
    return Response.json({ error: String((e as Error).message ?? e) }, { status: 500 });
  }
}
