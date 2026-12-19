import { readDrawingShared, drawingReadConfigured } from "@/lib/drawingRead";

export const dynamic = "force-dynamic";
export const maxDuration = 150;

/** POST { path } -> the roll details read from that drawing (a suggestion, never saved by itself). A drawing is read once and remembered. */
export async function POST(req: Request) {
  const { path, fresh } = (await req.json().catch(() => ({}))) as { path?: string; fresh?: boolean };
  if (!path) return Response.json({ error: "No drawing given." }, { status: 400 });
  try {
    if (!drawingReadConfigured()) return Response.json({ error: "The drawing reader is not set up." }, { status: 503 });
    return Response.json(await readDrawingShared(path, !!fresh));
  } catch (e) {
    return Response.json({ error: String((e as Error).message ?? e) }, { status: 500 });
  }
}
