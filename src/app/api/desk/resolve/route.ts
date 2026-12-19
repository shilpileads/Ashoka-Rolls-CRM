import { query } from "@/lib/db";

export const dynamic = "force-dynamic";

/** The quotation desk asks which app enquiry a desk page belongs to (it may be a moment late in knowing). */
export async function GET(req: Request) {
  const desk = new URL(req.url).searchParams.get("desk") ?? "";
  if (!desk) return Response.json({ enquiryId: null });
  const r = await query<{ enquiry_id: number }>("SELECT enquiry_id FROM desk_links WHERE desk_id=$1", [desk]).catch(() => []);
  return Response.json({ enquiryId: r[0]?.enquiry_id ?? null });
}
