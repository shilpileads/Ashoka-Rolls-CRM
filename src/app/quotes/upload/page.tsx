import { PageHead } from "@/components/ui";
import { listUsers } from "@/lib/data";
import UploadQuote from "@/components/UploadQuote";
import QuoteFromFile from "@/components/QuoteFromFile";

export const dynamic = "force-dynamic";

/** A quotation a sales manager made outside the app: upload its file and record it (with the enquiry, or as a new enquiry made from it). */
export default async function UploadQuotePage({ searchParams }: { searchParams: Promise<{ enquiry?: string }> }) {
  const sp = await searchParams;
  const users = await listUsers();
  const managers = users.filter((u) => ["sales", "admin"].includes(String(u.role))).map((u) => ({ id: u.id, name: u.name }));
  const enq = sp.enquiry && /^\d+$/.test(sp.enquiry) ? parseInt(sp.enquiry, 10) : null;
  return (
    <>
      <PageHead title="Upload an existing quotation" sub="A quotation made outside the app (for example by a sales manager): upload the file, check what was read, record it." />
      <QuoteFromFile enquiryId={enq} />
      <UploadQuote managers={managers} presetEnquiry={enq} />
    </>
  );
}
