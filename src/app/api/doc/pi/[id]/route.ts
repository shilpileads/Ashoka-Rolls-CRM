import { piPdf } from "@/lib/docPdf";
import { DrivePdfStorageError } from "@/lib/drivePdf";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  let r;
  try {
    r = await piPdf(parseInt((await ctx.params).id, 10));
  } catch (error) {
    if (error instanceof DrivePdfStorageError) return new Response(error.message, { status: 503 });
    throw error;
  }
  if (!r) return new Response("Not found", { status: 404 });
  const dl = new URL(req.url).searchParams.get("dl") === "1";
  return new Response(new Uint8Array(r.buffer), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${dl ? "attachment" : "inline"}; filename="${r.filename.replace(/[^\x20-\x7e]/g, "-").replace(/"/g, "")}"`, "Cache-Control": "no-store" } });
}
