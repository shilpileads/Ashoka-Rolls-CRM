import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** "Challan (upload)" for one enquiry: the upload screen with this enquiry already chosen. */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const id = parseInt((await params).id, 10);
  redirect(`/desk/challan/new?enquiry=${id}`);
}
