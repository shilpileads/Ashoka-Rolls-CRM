import Link from "@/components/NoPrefetchLink";
import { PageHead } from "@/components/ui";

const GROUPS: { title: string; items: { href: string; label: string; note: string }[] }[] = [
  { title: "Check your data", items: [
    { href: "/leads-check", label: "Check leads", note: "Read each lead's mails, make it a client, keep it, or hide it" },
    { href: "/tally", label: "Tally mapping", note: "Confirm companies that may be the same as a Tally party" },
    { href: "/info-import", label: "Added from info@", note: "Everything that came only from the info@ mailbox" },
    { href: "/checkup", label: "Enquiry check-up", note: "One enquiry at a time: only the ones that do not make sense, with the fix" },
    { href: "/review", label: "To review", note: "Quotation-only records, possible duplicates, old history" },
  ] },
  { title: "Records", items: [
    { href: "/enquiries", label: "All enquiries", note: "The full list, newest first" },
    { href: "/quotedesk", label: "New enquiry", note: "Add an enquiry by hand" },
    { href: "/quotes", label: "Quotations", note: "Every quotation and its revisions" },
    { href: "/approvals", label: "Approvals", note: "Quotations waiting for sign-off" },
    { href: "/contacts", label: "Contacts", note: "People at each company" },
  ] },
  { title: "Setup", items: [
    { href: "/managers", label: "Sales managers", note: "Who handles which companies" },
    { href: "/rates", label: "Rate card", note: "Roller types, coatings and rates" },
    { href: "/import", label: "Import data", note: "Bring in a spreadsheet" },
    { href: "/settings", label: "Settings", note: "Company details and preferences" },
    { href: "/ask", label: "Ask Ashoka (AI)", note: "Ask a question about your data" },
  ] },
];

export default function Tools() {
  return (
    <>
      <PageHead title="Tools" sub="Everything else, in one place. The four things you use every day are in the left menu." />
      <div className="space-y-5">
        {GROUPS.map((g) => (
          <section key={g.title}>
            <h2 className="mb-1.5 text-[12px] font-bold uppercase tracking-wider text-stone-700">{g.title}</h2>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {g.items.map((i) => (
                <Link key={i.href} href={i.href} className="rounded-xl border border-stone-300 bg-white px-4 py-3 hover:border-red-400">
                  <div className="text-[14px] font-semibold text-stone-950">{i.label}</div>
                  <div className="text-[12px] text-stone-600">{i.note}</div>
                </Link>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
