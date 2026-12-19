import { orderDetails } from "@/lib/orderDetail";

export const dynamic = "force-dynamic";

/** GET ?ids=1,2 -> what each of those orders holds (enquiry, quotation, PI, PO and journey), to compare an uploaded paper with. */
export async function GET(req: Request) {
  const p = new URL(req.url).searchParams;
  const ids = (p.get("ids") ?? "").split(",").map((x) => parseInt(x, 10)).filter((x) => Number.isInteger(x) && x > 0).slice(0, 8);
  return Response.json({ details: ids.length ? await orderDetails(ids, (p.get("po") ?? "").slice(0, 60)) : {} });
}
