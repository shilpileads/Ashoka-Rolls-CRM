import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** "Receive rollers" is the challan page now: upload the challan or type it, with every field, tied to the enquiry, PI, PO and quotation. */
export default async function NewJobcard({ searchParams }: { searchParams: Promise<{ enquiry?: string; party?: string }> }) {
  const { enquiry, party } = await searchParams;
  const q = new URLSearchParams(Object.entries({ enquiry: enquiry ?? "", party: party ?? "" }).filter(([, v]) => v)).toString();
  redirect(`/desk/challan/new${q ? `?${q}` : ""}`);
}
