import { PageHead } from "@/components/ui";
import { listUsers } from "@/lib/data";
import QuoteUploadFlow from "@/components/QuoteUploadFlow";

export const dynamic = "force-dynamic";

/** A quotation a sales manager made outside the app: upload its file and record it (with the enquiry, or as a new enquiry made from it). */
export default async function UploadQuotePage({ searchParams }: { searchParams: Promise<{ enquiry?: string; quote?: string }> }) {
  const sp = await searchParams;
  const users = await listUsers();
  const managers = users.filter((u) => ["sales", "admin"].includes(String(u.role))).map((u) => ({ id: u.id, name: u.name }));
  const enq = sp.enquiry && /^\d+$/.test(sp.enquiry) ? parseInt(sp.enquiry, 10) : null;
  const qid = sp.quote && /^\d+$/.test(sp.quote) ? parseInt(sp.quote, 10) : null;
  return (
    <>
      <PageHead title="Upload an existing quotation" sub="A quotation made outside the app (for example by a sales manager): upload the file, then keep it as it is or make it in our format." />
      <QuoteUploadFlow managers={managers} presetEnquiry={enq} quoteId={qid} />
    </>
  );
}
