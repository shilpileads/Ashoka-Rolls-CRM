import { invoicePdf } from "@/lib/docPdf";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const r = await invoicePdf(parseInt((await ctx.params).id, 10));
  if (!r) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(r.buffer), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${r.filename}"` } });
}
