import { one, run } from "@/lib/db";
import { ensurePending, execute, undo } from "@/lib/chat/actions";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  await ensurePending();
  const id = Number(new URL(req.url).searchParams.get("id"));
  const p = await one<{ status: string; result: string | null }>("SELECT status, result FROM chat_pending WHERE id=$1", [id]);
  return Response.json(p ?? { error: "not found" });
}

/** POST { id, decision: "do" | "cancel" | "undo" } on a card the chat proposed. Nothing changes in the app until "do". */
export async function POST(req: Request) {
  try {
    await ensurePending();
    const { id, decision } = (await req.json()) as { id: number; decision: "do" | "cancel" | "undo" };
    const p = await one<{ id: number; action: string; args: Record<string, unknown>; status: string; undo: Record<string, unknown> | null }>("SELECT id, action, args, status, undo FROM chat_pending WHERE id=$1", [Number(id)]);
    if (!p) return Response.json({ error: "That card no longer exists." }, { status: 404 });
    if (decision === "cancel") { await run("UPDATE chat_pending SET status='cancelled', done_at=now() WHERE id=$1 AND status='pending'", [p.id]); return Response.json({ status: "cancelled" }); }
    if (decision === "undo") {
      if (p.status !== "done" || !p.undo) return Response.json({ error: "Nothing to undo." }, { status: 400 });
      const text = await undo(p.undo);
      await run("UPDATE chat_pending SET status='undone', done_at=now() WHERE id=$1", [p.id]);
      return Response.json({ status: "undone", text });
    }
    if (p.status !== "pending") return Response.json({ error: `Already ${p.status}.` }, { status: 400 });
    const r = await execute(p.action, p.args);
    await run("UPDATE chat_pending SET status='done', result=$2, undo=$3::jsonb, done_at=now() WHERE id=$1", [p.id, r.text, JSON.stringify(r.undo)]);
    return Response.json({ status: "done", text: r.text, link: r.link ?? null });
  } catch (e) {
    return Response.json({ error: String((e as Error).message ?? e) }, { status: 500 });
  }
}
