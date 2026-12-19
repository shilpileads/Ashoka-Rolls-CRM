import { NextResponse } from "next/server";
import { hideDrawing } from "@/lib/hiddenDrawings";

export const dynamic = "force-dynamic";

/** Takes a file off an enquiry's drawing list on the costing sheet (a logo, our own quotation). The file is kept. Body: { enquiryId, key }. */
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { enquiryId?: number; key?: string };
  const id = Number(b.enquiryId), key = String(b.key ?? "").trim();
  if (!Number.isInteger(id) || !key) return NextResponse.json({ error: "bad request" }, { status: 400 });
  await hideDrawing(id, key);
  return NextResponse.json({ ok: true });
}
