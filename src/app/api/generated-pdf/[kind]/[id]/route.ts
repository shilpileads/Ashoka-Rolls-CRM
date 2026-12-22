import { readStoredPdf, type GeneratedPdfType } from "@/lib/drivePdf";

export const dynamic = "force-dynamic";

const TYPES = new Set<GeneratedPdfType>(["quote", "pi", "invoice"]);

export async function GET(req: Request, ctx: { params: Promise<{ kind: string; id: string }> }) {
  const { kind, id: rawId } = await ctx.params;
  const id = Number.parseInt(rawId, 10);
  if (!TYPES.has(kind as GeneratedPdfType) || !Number.isSafeInteger(id) || id < 1) {
    return new Response("Not found", { status: 404 });
  }
  const stored = await readStoredPdf(kind as GeneratedPdfType, id);
  if (!stored) return new Response("Not found", { status: 404 });
  const download = new URL(req.url).searchParams.get("dl") === "1";
  const filename = stored.filename.replace(/["\r\n]/g, "");
  return new Response(new Uint8Array(stored.buffer), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
