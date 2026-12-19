import Link from "@/components/NoPrefetchLink";
import { redirect } from "next/navigation";
import { one, query } from "@/lib/db";
import { listSalesManagers } from "@/lib/data";
import { createFromMail } from "@/lib/mailActions";
import { getRollOptions } from "@/lib/rollOptions";
import { parseMail } from "@/lib/rollParse";
import { refLabel } from "@/lib/clientRef";
import { docHref } from "@/lib/files";
import { PageHead, fmtDate } from "@/components/ui";
import { readMailCached } from "@/lib/textRead";
import { findClient } from "@/lib/clientMatch";
import { parseSignature } from "@/lib/ingest/contacts";
import { listAddresses } from "@/lib/addresses";
import { addressHints } from "@/lib/addressHints";
import DraftEnquiry from "@/components/DraftEnquiry";
import MailBrief from "@/components/MailBrief";
import CompanyResearch from "@/components/CompanyResearch";
import { ourRecipients, routeLabel } from "@/lib/mailRoute";

export const dynamic = "force-dynamic";
const COMPANY_LINE = /\b(pvt|private|ltd|limited|llp|industries|mills?|papers?|boards?|packaging|enterprises?|corporation|corp|company|traders|engineering|works|steel|exports?|polymers|textiles?|group)\b/i;

export default async function Draft({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const mid = (await searchParams).m;
  if (!mid) redirect("/mail");
  const m = await one<{ gmail_msg_id: string; subject: string | null; from_addr: string | null; from_name: string | null; sent_at: string; body_text: string | null; body_html: string | null; to_addr: string | null; cc_addr: string | null; mailbox: string | null; arrived_to: string | null; thread_id: string | null; client_id: number | null; client: string | null }>(
    `SELECT m.gmail_msg_id, m.subject, m.from_addr, m.from_name, m.sent_at::text AS sent_at, m.body_text, m.body_html, m.to_addr, m.cc_addr, m.mailbox, m.arrived_to, m.thread_id, m.client_id, c.name AS client
     FROM emails m LEFT JOIN clients c ON c.id=m.client_id WHERE m.gmail_msg_id=$1`, [mid]);
  if (!m) redirect("/mail");

  const [managers, options, atts, mgr] = await Promise.all([
    listSalesManagers(), getRollOptions(),
    query<{ id: number; filename: string; saved_path: string | null }>(
      `SELECT a.id, a.filename, a.saved_path FROM email_attachments a
       WHERE a.email_key=$1 OR a.email_key IN (SELECT t.gmail_msg_id FROM emails t WHERE t.thread_id=$2 AND $2 IS NOT NULL) ORDER BY a.id`, [mid, m.thread_id]),
    m.client_id ? one<{ m: number | null }>("SELECT sales_manager_id AS m FROM enquiries WHERE client_id=$1 AND sales_manager_id IS NOT NULL AND duplicate_of IS NULL ORDER BY enquiry_date DESC, id DESC LIMIT 1", [m.client_id]) : Promise.resolve(null),
  ]);
  // the sales manager the mail was addressed to (sumit@ -> Sumit Goel) comes first; only when it came to marketing@ / info@ does the company's usual manager apply
  const rcpt = ourRecipients(m.to_addr, m.cc_addr);
  const addressedTo = [...rcpt.to, ...rcpt.cc].map((loc) => managers.find((u) => { const f = u.name.toLowerCase().split(/\s+/)[0]; return f === loc || (loc.length >= 3 && u.name.toLowerCase().replace(/\s+/g, "").startsWith(loc)); })).find(Boolean) ?? null;
  const parsed = parseMail(m.subject, m.body_text, atts.map((a) => ({ filename: a.filename })));
  const guess = (m.body_text ?? "").replace(/\r/g, "").split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 80)
    .find((l) => l.length > 5 && l.length < 70 && COMPANY_LINE.test(l) && !/@|www\.|http|^from:|^to:|^subject:|ashoka/i.test(l)) ?? "";
  // the AI reads the mail the way a person would: who sent it (company, person, phone), the kind of work, and which roller each drawing's file name means
  const ai = await readMailCached(mid, m.subject ?? "", m.body_text ?? "", atts.map((a) => a.filename), { name: m.from_name, email: m.from_addr }, (await searchParams).fresh === "1").catch(() => null);
  const company = (ai?.company ?? "").trim() || guess;
  // the company named in the signature, spelt exactly as one we already have (a client in Tally first), wins over a company guessed from the sender's email domain
  const named = company ? await one<{ id: number; name: string }>("SELECT id, name FROM clients WHERE NOT hidden AND NOT not_a_company AND (lower(name)=lower($1) OR id IN (SELECT client_id FROM client_aliases WHERE lower(alias)=lower($1))) ORDER BY in_tally DESC, id LIMIT 1", [company]) : null;
  const found = named ?? (m.client_id ? { id: m.client_id, name: m.client ?? "" } : await findClient(company, m.from_addr));
  const status = found ? await one<{ in_tally: boolean; tally_name: string | null }>("SELECT in_tally, tally_name FROM clients WHERE id=$1", [found.id]) : null;
  const addresses = found ? await listAddresses(found.id) : [];
  const hints = found ? await addressHints(found.id).catch(() => []) : [];
  const sig = parseSignature(m.body_text ?? "", m.from_name, m.from_addr ?? "");
  const person = {
    name: ai?.contact_name || sig.name, designation: ai?.contact_designation || sig.designation,
    phone: ai?.contact_phone || sig.phones.join("; ") || null, email: ai?.contact_email || m.from_addr,
  };
  const rollerOf = new Map((ai?.attachments ?? []).map((x) => [x.file, x.roll_type] as const));
  const kind = (ai?.kind ?? "") || parsed.work.join(" + ");
  const workType = ai?.work === "new_roll" || ai?.work === "jobwork" ? ai.work : parsed.type;

  const fromDrawings = parsed.rolls.map((r) => {
    const att = r.drawing_file ? atts.find((a) => a.filename === r.drawing_file) : atts.find((a) => r.drawing_no && a.filename.replace(/[^a-z0-9]/gi, "").toLowerCase().includes(r.drawing_no.replace(/[^a-z0-9]/gi, "").toLowerCase()));
    return { roll_type: (att?.filename ? rollerOf.get(att.filename) : null) ?? r.roll_type, coating: r.coating, qty: r.qty, dia: r.dia, fl: r.fl, other_spec: r.other_spec, drawing_no: r.drawing_no, field_status: r.notes ?? null, drawing_href: att ? docHref(att.saved_path) : null, drawing_file: att?.filename ?? null };
  });
  // when the mail itself describes the roll ("1 EA of a Beloit transfer roll, drawings attached"), that is the enquiry: one line for it, not one per attached drawing
  const digits = (x: string) => x.replace(/[^0-9a-z]/gi, "").toLowerCase();
  const rollInits = ai?.rolls?.length
    ? ai.rolls.map((r, i) => {
        const nums = String(r.drawing_no ?? "").split(/[,;/ ]+/).map((x) => x.trim()).filter((x) => x.length >= 4);
        const byMap = (ai.attachments ?? []).filter((x) => x.belongs_to === i).map((x) => atts.find((a) => a.filename === x.file)).filter(Boolean);
        const byNum = atts.filter((a) => nums.some((n) => digits(a.filename).includes(digits(n))));
        const mine = [...new Map([...byMap, ...byNum].map((a) => [a!.filename, a!])).values()].sort((a, b) => Number(/[.]pdf$/i.test(b.filename)) - Number(/[.]pdf$/i.test(a.filename)));
        const att = mine[0];
        const more = r as { repair_work?: string | null; bearing_centre?: number | null; job_kind?: string | null };
        return { roll_type: r.roll_type, coating: r.coating, qty: r.qty, dia: r.dia, fl: r.fl, oal: r.oal ?? null, repair_work: more.repair_work ?? null, bearing_centre: more.bearing_centre ?? null, job_kind: more.job_kind ?? null, other_spec: r.other_spec, drawing_no: r.drawing_no, field_status: r.roll_type ? null : { roll_type: "unsure" }, drawing_href: att ? docHref(att.saved_path) : null, drawing_file: att?.filename ?? null };
      })
    : fromDrawings;

  return (
    <>
      <PageHead title="New enquiry from mail" sub="Check the details, change anything, then press Save enquiry. Nothing is saved until you do." />
      <div className="space-y-5">
        <section className="rounded-2xl border-2 border-sky-300 bg-sky-50/40 p-3">
          <div className="mb-2 flex items-center gap-2"><span className="rounded-full bg-sky-600 px-2.5 py-0.5 text-[12px] font-bold text-white">1</span><h2 className="text-[16px] font-bold text-stone-950">The mail from the client</h2><span className="text-[12px] text-stone-700">read it, and check who it was addressed to</span></div>
        <div className="space-y-2">
          <details className="group rounded-xl border border-stone-300 bg-white">
            <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-1.5 text-[12.5px] [&::-webkit-details-marker]:hidden">
              <span className="text-stone-500 transition group-open:rotate-90">▸</span><b className="text-stone-950">The mail</b>
              <span className="max-w-[34rem] truncate text-stone-800">{m.subject || "(no subject)"}</span>
              <span className="text-[11.5px] text-stone-600">{fmtDate(m.sent_at)} · {m.from_name || m.from_addr}</span>
              {atts.length > 0 && <span className="rounded bg-stone-100 px-1.5 text-[11px] text-stone-700">📎 {atts.length}</span>}
            </summary>
          <div className="border-t border-stone-200 p-3">
            <div className="text-[13px] font-semibold text-stone-900">{m.subject || "(no subject)"}</div>
            <div className="mb-2 text-xs text-stone-600">{fmtDate(m.sent_at)} · {m.from_name ? `${m.from_name} ` : ""}&lt;{m.from_addr}&gt;</div>
            {m.body_html ? (
              <iframe title="mail" sandbox="" className="h-[28rem] w-full resize-y rounded-lg border border-stone-200 bg-white"
                srcDoc={`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><base target="_blank"><style>body{font:13px Arial,sans-serif;color:#1c1917;margin:10px}table{border-collapse:collapse}td,th{border:1px solid #d6d3d1;padding:3px 6px}</style>${m.body_html}`} />
            ) : (
              <pre className="max-h-[28rem] overflow-auto whitespace-pre-wrap font-sans text-[13px] text-stone-700">{(m.body_text ?? "").trim()}</pre>
            )}
            {atts.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2 text-xs">
                {atts.map((a) => { const h = docHref(a.saved_path); return h ? <a key={a.id} href={h} target="_blank" className="rounded-md bg-stone-100 px-2 py-1 font-medium text-stone-900 hover:bg-red-50">📎 {a.filename}</a> : null; })}
              </div>
            )}
          </div>
          </details>
          <details className="group rounded-xl border border-stone-300 bg-white"><summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-1.5 text-[12.5px] [&::-webkit-details-marker]:hidden"><span className="text-stone-500 transition group-open:rotate-90">▸</span><b className="text-stone-950">Came to</b><span className="text-stone-800">{routeLabel(m.to_addr, m.cc_addr, m.mailbox, m.arrived_to)}</span></summary><div className="space-y-1 border-t border-stone-200 px-3 py-2 text-[12px] text-stone-800"><div><b>To:</b> {m.to_addr || "—"}</div><div><b>Cc:</b> {m.cc_addr || "—"}</div><div><b>Landed in:</b> {m.mailbox || "—"}@</div></div></details>
          <details className="group rounded-xl border border-stone-300 bg-white"><summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-1.5 text-[12.5px] [&::-webkit-details-marker]:hidden"><span className="text-stone-500 transition group-open:rotate-90">▸</span><b className="text-stone-950">Brief me on this mail</b><span className="text-stone-600">uses AI, about a minute</span></summary><div className="border-t border-stone-200 p-2"><MailBrief mid={mid} /></div></details>
          <details className="group rounded-xl border border-stone-300 bg-white"><summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-1.5 text-[12.5px] [&::-webkit-details-marker]:hidden"><span className="text-stone-500 transition group-open:rotate-90">▸</span><b className="text-stone-950">Research this company on the web</b><span className="text-stone-600">who they are, whether they run machines that need rolls</span></summary><div className="border-t border-stone-200 p-2"><CompanyResearch mid={mid} /></div></details>
          <Link href="/mail" className="text-sm text-stone-700 underline">← Back to New enquiries</Link>
        </div>
        </section>
        <section className="rounded-2xl border-2 border-amber-300 bg-amber-50/30 p-3">
          <div className="mb-2 flex items-center gap-2"><span className="rounded-full bg-amber-600 px-2.5 py-0.5 text-[12px] font-bold text-white">2</span><h2 className="text-[16px] font-bold text-stone-950">Enquiry form</h2><span className="text-[12px] text-stone-700">check the details, change anything, then press Save enquiry</span></div>
          <div className="rounded-xl border border-stone-300 bg-white p-4">
            <DraftEnquiry
              mid={mid} subject={m.subject ?? ""} clientId={found?.id ?? null} clientName={found?.name ?? null} guessCompany={company} addresses={addresses} hints={hints} autoRead clientStatus={status} fitLine={ai?.fit ? { ...ai.fit, industry: ai.industry ?? null } : null} industry={ai?.industry ?? ""} preset={{ street: ai?.street ?? null, city: ai?.city ?? null, state: ai?.state || ai?.country || null }} contactLine={[person.name, person.designation, person.phone, person.email].filter(Boolean).join(" · ")}
              defaults={{ clientRef: refLabel(m.subject) ?? "", date: m.sent_at.slice(0, 10), work: workType, kind, managerId: String(addressedTo?.id ?? mgr?.m ?? ""), source: /exhibition|\bexpo\b|\bstalls?\b|trade ?fair|met (?:you|us|our|him|her|ruksan|your)|visited our (?:stand|booth)/i.test(`${m.subject ?? ""} ${(m.body_text ?? "").slice(0, 1500)}`) ? "Exhibition" : "Email" }}
              managers={managers.map((u) => ({ id: u.id, name: u.name }))} options={options}
              rolls={rollInits}
              action={createFromMail}
            />
          </div>
        </section>
      </div>
    </>
  );
}
