import { one } from "@/lib/db";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** "Revise quotation" from the + New menu: straight to the revise page of this enquiry's latest quotation. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = parseInt((await params).id, 10);
  const q = await one<{ id: number }>("SELECT id FROM quotes WHERE enquiry_id=$1 AND NOT is_test ORDER BY revision DESC, id DESC LIMIT 1", [id]);
  if (!q) redirect(`/enquiries/${id}/quote`); // nothing to revise yet: make the first quotation
  redirect(`/enquiries/${id}/quote?revise=${q.id}`);
}
