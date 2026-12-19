import { piPdf } from "@/lib/docPdf";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const r = await piPdf(parseInt((await ctx.params).id, 10));
  if (!r) return new Response("Not found", { status: 404 });
  const dl = new URL(req.url).searchParams.get("dl") === "1";
  return new Response(new Uint8Array(r.buffer), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${dl ? "attachment" : "inline"}; filename="${r.filename.replace(/[^\x20-\x7e]/g, "-").replace(/"/g, "")}"`, "Cache-Control": "no-store" } });
}
