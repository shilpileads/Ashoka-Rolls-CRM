import Link from "@/components/NoPrefetchLink";
import LiveSearch from "@/components/LiveSearch";
import { query } from "@/lib/db";
import { cached, keyOf } from "@/lib/cache";
import { PageHead, btnCls, btnGhost, inputCls } from "@/components/ui";

/** The same list as a Google Sheet in the company Drive (refreshed from the Excel download when asked). */
const GOOGLE_SHEET = "https://docs.google.com/spreadsheets/d/1-dbib2pAOOoDUAfFg1bRjawW3BfMBZs3OMNan1c8c_Q/edit";

type SP = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
const dash = <span className="text-stone-300">—</span>;

type Row = { id: number; name: string | null; designation: string | null; email: string | null; email2: string | null; phone: string | null; phone2: string | null; is_primary: boolean; client_id: number; client: string; location: string | null; market: string | null; city: string | null; state: string | null };

export default async function Contacts({ searchParams }: { searchParams: SP }) {
  const sp = await searchParams;
  const q = first(sp.q);
  const missing = first(sp.missing); // phone | email | designation | name
  const where: string[] = [];
  const p: unknown[] = [];
  if (q) { p.push(`%${q}%`); where.push(`(ct.name ILIKE $${p.length} OR ct.email ILIKE $${p.length} OR ct.email2 ILIKE $${p.length} OR name_match(c.name, $${p.length}) OR ct.designation ILIKE $${p.length} OR ct.phone ILIKE $${p.length} OR ct.phone2 ILIKE $${p.length} OR c.city ILIKE $${p.length})`); }
  if (missing === "phone") where.push("(COALESCE(ct.phone,'')='' AND COALESCE(ct.phone2,'')='')");
  if (missing === "email") where.push("(COALESCE(ct.email,'')='' AND COALESCE(ct.email2,'')='')");
  if (missing === "designation") where.push("COALESCE(ct.designation,'')=''");
  if (missing === "name") where.push("COALESCE(ct.name,'')=''");

  const rows = await cached("contacts-sheet:" + keyOf([q, missing]), 900_000, () => query<Row>(
    `SELECT ct.id, ct.name, ct.designation, ct.email, ct.email2, ct.phone, ct.phone2, ct.is_primary, c.id AS client_id, c.name AS client,
            c.serviced_from AS location, c.market_type AS market, c.city, c.state
     FROM contacts ct JOIN clients c ON c.id = ct.client_id
     ${where.length ? "WHERE " + where.join(" AND ") : ""}
     ORDER BY c.name, ct.is_primary DESC, ct.name NULLS LAST, ct.id LIMIT 5000`, p));
  const [tot] = await query<{ n: number; cos: number; with_phone: number; with_email: number; with_des: number }>(
    `SELECT count(*)::int AS n, count(DISTINCT client_id)::int AS cos,
            count(*) FILTER (WHERE COALESCE(phone,'')<>'' OR COALESCE(phone2,'')<>'')::int AS with_phone,
            count(*) FILTER (WHERE COALESCE(email,'')<>'' OR COALESCE(email2,'')<>'')::int AS with_email,
            count(*) FILTER (WHERE COALESCE(designation,'')<>'')::int AS with_des FROM contacts`);
  const dl = "/api/export?what=contacts";

  return (
    <>
      <PageHead title="Contacts" sub={`${tot?.n ?? 0} people in ${tot?.cos ?? 0} companies · ${tot?.with_email ?? 0} with an email · ${tot?.with_phone ?? 0} with a phone number · ${tot?.with_des ?? 0} with a designation`}
        right={<div className="flex flex-wrap gap-2">
          <a href={GOOGLE_SHEET} target="_blank" rel="noreferrer" className={btnCls}>Open as Google Sheet</a>
          <a href={dl} className={btnGhost}>Download Excel</a>
        </div>} />
      <form className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-stone-200 bg-white p-3">
        <LiveSearch name="q" defaultValue={q} placeholder="Search name, company, email, phone, designation, city" className={inputCls + " max-w-md flex-1"} />
        <select name="missing" defaultValue={missing ?? ""} className={inputCls + " !w-auto"}>
          <option value="">All contacts</option>
          <option value="email">Missing email</option>
          <option value="phone">Missing phone</option>
          <option value="designation">Missing designation</option>
          <option value="name">Missing name</option>
        </select>
        <button className={btnCls}>Search</button>
        <span className="ml-auto text-xs text-stone-500">Showing {rows.length}{rows.length >= 5000 ? "+" : ""} {q || missing ? "matching" : ""} contacts · the Excel and the Google Sheet always carry all {tot?.n ?? 0}</span>
      </form>
      <div className="max-h-[75vh] overflow-auto rounded-xl border border-stone-200 bg-white shadow-sm">
        <table className="w-full min-w-[1180px] text-sm">
          <thead className="sticky top-0 z-10 bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500 shadow-[0_1px_0_#e7e5e4]">
            <tr><th className="p-3">Company</th><th className="p-3">Location</th><th className="p-3">Name</th><th className="p-3">Designation</th><th className="p-3">Email</th><th className="p-3">Email 2</th><th className="p-3">Phone</th><th className="p-3">Phone 2</th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-stone-100 hover:bg-stone-50">
                <td className="p-3"><Link className="font-medium text-red-700 hover:underline" href={`/clients/${r.client_id}`}>{r.client}</Link></td>
                <td className="p-3 text-xs text-stone-500">{[r.city, r.state].filter(Boolean).join(", ") || dash}{r.location && <div className="text-stone-400">{r.location}</div>}</td>
                <td className="p-3">{r.name ?? dash}{r.is_primary && <span className="ml-1.5 rounded bg-stone-100 px-1.5 py-0.5 text-[10px] font-medium uppercase text-stone-500">main</span>}</td>
                <td className="p-3">{r.designation ?? dash}</td>
                <td className="p-3">{r.email ? <a className="hover:text-red-700" href={`mailto:${r.email}`}>{r.email}</a> : dash}</td>
                <td className="p-3">{r.email2 ? <a className="hover:text-red-700" href={`mailto:${r.email2}`}>{r.email2}</a> : dash}</td>
                <td className="p-3 whitespace-nowrap">{r.phone ?? dash}</td>
                <td className="p-3 whitespace-nowrap">{r.phone2 ?? dash}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={8} className="p-8 text-center text-stone-400">No contacts match.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}
