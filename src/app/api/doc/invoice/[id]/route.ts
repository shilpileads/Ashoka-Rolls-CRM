import { invoicePdf } from "@/lib/docPdf";
import { DrivePdfStorageError } from "@/lib/drivePdf";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  let r;
  try {
    r = await invoicePdf(parseInt((await ctx.params).id, 10));
  } catch (error) {
    if (error instanceof DrivePdfStorageError) return new Response(error.message, { status: 503 });
    throw error;
  }
  if (!r) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(r.buffer), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${r.filename}"` } });
}
