import { fuzzyCompanies } from "@/lib/fuzzy";
import { askedNumber, quoteSets, rateText } from "@/lib/quoteNumber";
import { allQuoteVersions } from "@/lib/quoteVersions";
import { deskEnquiries, deskInvoices, deskPis, deskQuotations, parseDF, STAGE_LABEL } from "@/lib/desk";
import { deskPos } from "@/lib/deskMore";
import { docHref } from "@/lib/files";

export const dynamic = "force-dynamic";

export interface SugItem { title: string; sub: string; tag?: string; tone?: "green" | "blue" | "amber" | "grey"; href: string }
export interface SugGroup { kind: string; items: SugItem[] }

const noPrefix = (n: string) => n.replace(/^ARLLP\/[^/]+\/\d{4}-\d{2}\//, "");
const sd = (d: string | null) => (d ? new Date(d.slice(0, 10) + "T00:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "2-digit" }) : "");
const rs = (v: number | null) => (v == null ? "" : "₹" + Math.round(v).toLocaleString("en-IN"));
const join = (...x: (string | null | undefined | false)[]) => x.filter(Boolean).join(" · ");

/**
 * GET ?q=... -> what the search boxes show as you type: companies (typos, words in any order, initials, city, alias, GST number, contact people), and the quotations, enquiries,
 * proforma invoices, POs and tax invoices that match the same words (company, roller, size, coating, a quotation / PI / invoice number such as M086).
 * A number-like search shows quotations first; anything else shows companies first.
 */
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 60);
  if (q.length < 2) return Response.json({ groups: [] });
  // written like a quotation number (M067, 067): that quotation only, one line for each company that has it
  if (askedNumber(q)?.sure) {
    const sets = quoteSets(await allQuoteVersions(), q, 8);
    if (sets.length) return Response.json({ groups: [{ kind: "Quotations", items: sets.map((s) => ({ title: s.client, sub: join(`Quotation ${s.short}`, s.versions.length > 1 ? `${s.versions.length} versions` : null, rateText(s.versions[0].lines), sd(s.versions[0].quote_date)), href: `/desk/quotations?q=${encodeURIComponent(s.short)}&c=${s.client_id}` })) }] satisfies SugGroup[] });
  }
  const f = { ...parseDF({ q }), n: 4 };
  const safe = async <T,>(p: Promise<T[]>): Promise<T[]> => { try { return await p; } catch { return []; } };
  const [cos, quo, enq, pis, pos, tis] = await Promise.all([
    safe(fuzzyCompanies(q, 6)),
    safe(deskQuotations(f)), safe(deskEnquiries(f)), safe(deskPis(f)), safe(deskPos(f)), safe(deskInvoices(f)),
  ]);
  const groups: SugGroup[] = [
    { kind: "Companies", items: cos.map((c) => ({ title: c.name, sub: join(c.via, c.city, c.state), tag: c.in_tally ? "Client" : "Lead", tone: c.in_tally ? "green" : "blue", href: `/desk/companies/${c.id}` })) },
    { kind: "Quotations", items: quo.slice(0, 4).map(({ top: r }) => ({ title: r.company, sub: join(`Quotation ${noPrefix(r.quote_no)}${r.revision > 0 ? ` Rev ${r.revision}` : ""}`, r.rollers ?? r.work, rs(r.value), sd(r.d)), tag: r.status === "sent" ? "Sent" : "Draft", tone: r.status === "sent" ? "green" : "amber", href: `/quotes/${r.id}` })) },
    { kind: "Enquiries", items: enq.slice(0, 4).map((r) => ({ title: r.company, sub: join(r.rollers ?? "Roller not read yet", r.work, sd(r.d)), tag: STAGE_LABEL[r.stage] ?? r.stage, tone: r.stage === "enquiry" ? "amber" : "green", href: `/enquiries/${r.id}` })) },
    { kind: "PI", items: pis.slice(0, 5).map(({ top: r, older }) => ({ title: r.company, sub: join(`PI ${r.pi_no ?? ""}${(r.rev ?? 0) > 0 ? ` Rev ${r.rev}` : ""}`, older.length ? `${older.length} earlier version${older.length > 1 ? "s" : ""}` : null, r.same_no ? `same number as ${r.same_no}` : null, rs(r.amount), sd(r.d)), tag: r.same_no ? "Same number" : r.sent_on ? "Sent" : "Not sent", tone: r.same_no ? "amber" : r.sent_on ? "green" : "amber", href: `/pi/${r.id}` })) },
    { kind: "PO", items: pos.slice(0, 3).map((r) => ({ title: r.company, sub: join(`PO ${r.po_no ?? "(no number)"}`, r.rollers ?? r.work, rs(r.value), sd(r.po_date)), href: docHref(r.pdf_url) ?? `/po/new?enquiry=${r.enquiry_id}&edit=${r.id}&back=/desk/po` })) },
    { kind: "Tax invoices", items: tis.slice(0, 3).map((r) => ({ title: r.company, sub: join(`Invoice ${r.invoice_no ?? ""}`, rs(r.amount), sd(r.d)), tag: r.settled ? "Paid" : "Due", tone: r.settled ? "green" : "amber", href: `/invoices/${r.id}` })) },
  ].filter((g) => g.items.length);
  // a number-like search (M086, 1234) is most likely a document: documents first
  if (/^[a-z]?-?\d{2,}$/i.test(q.replace(/\s+/g, ""))) groups.sort((a, b) => (a.kind === "Companies" ? 1 : 0) - (b.kind === "Companies" ? 1 : 0));
  return Response.json({ groups });
}
