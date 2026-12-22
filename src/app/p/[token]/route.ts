import { one } from "@/lib/db";
import { piPdf } from "@/lib/docPdf";
import { DrivePdfStorageError } from "@/lib/drivePdf";

export const dynamic = "force-dynamic";

/** The link sent on WhatsApp: opens the proforma invoice PDF. The token is long and random, so only people who were sent the link can open it. */
export async function GET(req: Request, ctx: { params: Promise<{ token: string }> }) {
  const t = (await ctx.params).token;
  if (!/^[A-Za-z0-9_-]{16,40}$/.test(t)) return new Response("Not found", { status: 404 });
  const p = await one<{ id: number }>("SELECT id FROM proforma_invoices WHERE share_token=$1", [t]);
  let r;
  try {
    r = p ? await piPdf(p.id) : null;
  } catch (error) {
    if (error instanceof DrivePdfStorageError) return new Response(error.message, { status: 503 });
    throw error;
  }
  if (!r) return new Response("Not found", { status: 404 });
  return new Response(new Uint8Array(r.buffer), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${new URL(req.url).searchParams.get("dl") === "1" ? "attachment" : "inline"}; filename="${r.filename.replace(/[^\x20-\x7e]/g, "-")}"`, "Cache-Control": "no-store" } });
}
