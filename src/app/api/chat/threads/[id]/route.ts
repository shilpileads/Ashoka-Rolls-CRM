import { deleteThread, renameThread, threadMessages } from "@/lib/chat/store";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };

export async function GET(_r: Request, ctx: Ctx) {
  const id = parseInt((await ctx.params).id, 10);
  if (!Number.isFinite(id)) return Response.json({ error: "No chat" }, { status: 400 });
  return Response.json({ messages: await threadMessages(id) });
}
export async function PATCH(req: Request, ctx: Ctx) {
  const id = parseInt((await ctx.params).id, 10);
  const { title } = (await req.json().catch(() => ({}))) as { title?: string };
  if (!Number.isFinite(id) || !title?.trim()) return Response.json({ error: "Give a name" }, { status: 400 });
  await renameThread(id, title.trim());
  return Response.json({ ok: true });
}
export async function DELETE(_r: Request, ctx: Ctx) {
  const id = parseInt((await ctx.params).id, 10);
  if (!Number.isFinite(id)) return Response.json({ error: "No chat" }, { status: 400 });
  await deleteThread(id);
  return Response.json({ ok: true });
}
