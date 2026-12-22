import { quotePdf } from "@/lib/quotePdf";
import { DrivePdfStorageError } from "@/lib/drivePdf";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const id = parseInt((await ctx.params).id, 10);
  let r;
  try {
    r = await quotePdf(id);
  } catch (error) {
    if (error instanceof DrivePdfStorageError) return new Response(error.message, { status: 503 });
    throw error;
  }
  if (!r) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(r.buffer), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `${new URL(req.url).searchParams.get("dl") === "1" ? "attachment" : "inline"}; filename="${r.filename}"`, "Cache-Control": "no-store, max-age=0" },
  });
}
