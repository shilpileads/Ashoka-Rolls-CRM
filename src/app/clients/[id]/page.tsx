import Link from "@/components/NoPrefetchLink";
import Dashboard from "@/app/page";
import { notFound } from "next/navigation";
import { one, query } from "@/lib/db";
import { listEnquiries, listSalesManagers } from "@/lib/data";
import { StageBadge, fmtDate, money } from "@/components/ui";
import { typeLabel } from "@/lib/stages";
import { docHref } from "@/lib/files";
import { INDUSTRIES } from "@/lib/industry";
import AddContact from "@/components/AddContact";
import OrdersStrip from "@/components/OrdersStrip";
import ContactUpload from "@/components/ContactUpload";
import CompanyManagerSelect from "@/components/CompanyManagerSelect";
import { addAlias, mergeIntoThis, removeAlias, renameClient, setIndustry } from "@/lib/leadActions";
import { companies, daysSince } from "@/lib/metrics";
import { inrShort } from "@/lib/estimate";
import { clientActiveSql } from "@/lib/activity";

type SP = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;
const SEE = "text-black underline decoration-stone-400 underline-offset-2 hover:text-red-700";

/** One company, top to bottom: the basics (client or lead, sales manager, industry, contacts), then the key numbers, enquiries, invoices and payments, documents and settings. */
export default async function Client({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: SP }) {
  const id = parseInt((await params).id, 10);
  const sp = await searchParams;
  const c = await one<Record<string, string | null> & { in_tally: boolean }>("SELECT * FROM clients WHERE id=$1", [id]);
  if (!c) notFound();
  const mgrs = await listSalesManagers();
  const isActive = c.in_tally ? (await one<{ a: boolean }>(`SELECT ${clientActiveSql("c")} AS a FROM clients c WHERE c.id=$1`, [id]))?.a ?? false : null;
  const mgrName = new Map(mgrs.map((m) => [m.id, m.name]));

  const aliases = await query<{ id: number; alias: string }>("SELECT id, alias FROM client_aliases WHERE client_id=$1 ORDER BY alias", [id]);
  const allNames = await query<{ name: string }>("SELECT name FROM clients WHERE id<>$1 AND NOT hidden AND NOT not_a_company ORDER BY in_tally DESC, name", [id]);
  const [contacts, enquiries, mgrRows, invoices, tot, me] = await Promise.all([
    query<{ name: string | null; designation: string | null; email: string | null; phone: string | null; email2: string | null; phone2: string | null }>("SELECT name, designation, email, phone, email2, phone2 FROM contacts WHERE client_id=$1 AND COALESCE(email,'') !~* '(credflow|ashokaroll|amdllp|mailer-daemon|noreply|no-reply)' ORDER BY is_primary DESC, (name IS NULL), name", [id]),
    listEnquiries({ client: [String(id)], limit: 300, tally: "all" } as never),
    query<{ id: number; mid: number | null; billing: boolean }>("SELECT id, sales_manager_id AS mid, (source IN ('Tally','Invoice (Credflow)')) AS billing FROM enquiries WHERE client_id=$1 AND duplicate_of IS NULL", [id]),
    query<{ id: number; enquiry_id: number; no: string | null; d: string | null; amt: number | null; open: number | null; settled: boolean | null; pdf: string | null; tcopy: string | null; mail: string | null }>(
      `SELECT i.id, i.enquiry_id, i.invoice_no AS no, i.invoice_date::text AS d, i.amount::float8 AS amt, i.open_amount::float8 AS open, i.settled, i.pdf_url AS pdf, i.tally_copy_url AS tcopy, i.mail_msg_id AS mail
       FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL ORDER BY i.invoice_date DESC NULLS LAST, i.id DESC`, [id]),
    one<{ billed: number; open: number; n: number }>("SELECT COALESCE(sum(i.amount),0)::float8 AS billed, COALESCE(sum(i.open_amount),0)::float8 AS open, count(*)::int AS n FROM invoices i JOIN enquiries e ON e.id=i.enquiry_id WHERE e.client_id=$1 AND e.duplicate_of IS NULL", [id]),
    companies({ mode: "all", location: [], market: [], industry: [], type: [], jw: [], manager: [], bucket: [], client: [String(id)] }),
  ]);
  const jw = await one<{ pending: number; oldest: number | null; challans: number }>(
    `SELECT COALESCE(sum(ro.qty_in - COALESCE((SELECT sum(l.qty_out) FROM jw_dispatch_lines l WHERE l.roller_id=ro.id),0)),0)::int AS pending,
            (current_date - min(COALESCE(ro.in_date, jc.challan_in_date)) FILTER (WHERE ro.qty_in > COALESCE((SELECT sum(l.qty_out) FROM jw_dispatch_lines l WHERE l.roller_id=ro.id),0)))::int AS oldest,
            count(DISTINCT jc.id)::int AS challans FROM jobcard_rollers ro JOIN jobcards jc ON jc.id=ro.jobcard_id WHERE jc.client_id=$1`, [id]);

  const co = me[0];
  const lastDays = co ? daysSince(co.last_order) : null;
  const ago = (d: number | null) => {
    if (d === null) return "no order yet";
    if (d < 31) return `${d} day${d === 1 ? "" : "s"} ago`;
    if (d < 365) return `${Math.round(d / 30.4)} months ago`;
    let y = Math.floor(d / 365.25), m = Math.round((d - y * 365.25) / 30.4);
    if (m >= 12) { y += 1; m = 0; }
    return `${y} year${y > 1 ? "s" : ""}${m ? ` ${m} month${m > 1 ? "s" : ""}` : ""} ago`;
  };
  const invOf = new Map<number, typeof invoices>(); for (const v of invoices) invOf.set(v.enquiry_id, [...(invOf.get(v.enquiry_id) ?? []), v]);
  const mid = new Map(mgrRows.map((r) => [r.id, r.mid]));
  const mix: Record<string, number> = {};
  for (const r of mgrRows) { const k = r.mid === null ? "none" : String(r.mid); mix[k] = (mix[k] ?? 0) + 1; }
  const mixEntries = Object.entries(mix).sort((a, b) => (a[0] === "none" ? 1 : b[0] === "none" ? -1 : b[1] - a[1]));
  const place = c.in_tally ? c.serviced_from : [c.city, c.state].filter(Boolean).join(", ");
  const box = "rounded-xl border border-stone-300 bg-white p-4";
  const h2 = "mb-2 text-[13px] font-extrabold uppercase tracking-wide text-black";
  const lab = "pt-1.5 text-[12px] font-extrabold uppercase tracking-wide";

  // new rolls and job work are two separate kinds of business: pick one, or see both under their own headings
  const show: "all" | "new" | "job" = first(sp.show) === "new" ? "new" : first(sp.show) === "job" ? "job" : "all";
  const kindN = await query<{ nr: boolean; n: number }>("SELECT (enquiry_type='new_roll') AS nr, count(*)::int AS n FROM enquiries WHERE client_id=$1 AND duplicate_of IS NULL AND binned_at IS NULL GROUP BY 1", [id]);
  const nNew = kindN.find((k) => k.nr)?.n ?? 0, nJob = kindN.find((k) => !k.nr)?.n ?? 0;
  const latest = await query<{ id: number; d: string | null; nr: boolean; stage: string; rollers: string | null }>(
    "SELECT e.id, e.enquiry_date::text AS d, (e.enquiry_type='new_roll') AS nr, e.stage, (SELECT string_agg(DISTINCT NULLIF(r.roll_type,''), ', ') FROM enquiry_rolls r WHERE r.enquiry_id=e.id) AS rollers FROM enquiries e WHERE e.client_id=$1 AND e.duplicate_of IS NULL AND e.binned_at IS NULL AND ($2::text IS NULL OR (e.enquiry_type='new_roll') = ($2='new')) ORDER BY e.enquiry_date DESC NULLS LAST, e.id DESC LIMIT 6", [id, show === "all" ? null : show]);
  const segHref = (v: string) => v === "all" ? `/clients/${id}` : `/clients/${id}?show=${v}`;
  const embed = (type: string) => <Dashboard searchParams={Promise.resolve({ client: String(id), period: "all", tally: "all", m: "all", t: "1", emb: "1", type })} />;
  return (
    <div className="space-y-4 text-black">
      <div>
        <Link href="/clients" className="text-[13px] font-semibold text-black underline decoration-stone-400 underline-offset-2 hover:text-red-700">← All companies</Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">{c.name}</h1>
        {(() => {
          const other = [...new Set([...aliases.map((a) => a.alias), c.in_tally && c.tally_name ? c.tally_name : null].filter((x): x is string => !!x && x.trim().toLowerCase() !== (c.name ?? "").trim().toLowerCase()))];
          return other.length ? <div className="mt-0.5 text-[13px] text-stone-700">Also known as: {other.join(" · ")}</div> : null;
        })()}
      </div>

      {/* the basics, one under another */}
      <div className={box}>
        <div className="grid grid-cols-[8rem_minmax(0,1fr)] items-start gap-x-4 gap-y-3 text-[14px]">
          <div className={lab}>Client or lead</div>
          <div><span className={`inline-block rounded px-2 py-0.5 text-[13px] font-bold ${c.in_tally ? "bg-emerald-100 text-emerald-800" : "bg-sky-100 text-sky-800"}`}>{c.in_tally ? "CLIENT (in Tally)" : "LEAD"}</span>{isActive !== null ? <span className={`ml-2 inline-block rounded px-2 py-0.5 text-[13px] font-bold ${isActive ? "bg-green-100 text-green-900" : "bg-stone-200 text-stone-700"}`} title="Active = invoiced in the last 12 months, or has an enquiry still open">{isActive ? "ACTIVE" : "DORMANT"}</span> : null}</div>

          <div className={lab}>Sales manager</div>
          <div className="flex flex-wrap items-start gap-x-6 gap-y-2">
            <CompanyManagerSelect clientId={id} company={c.name ?? ""} current={Number(c.sales_manager_id) || null} second={Number(c.second_manager_id) || null} managers={mgrs.map((m) => ({ id: m.id, name: m.name }))} counts={mix} total={mgrRows.length} />
            <div className="text-[13px]">
              <div className="mb-1 font-semibold">On its enquiries now</div>
              <div className="flex flex-wrap gap-1">
                {mixEntries.length === 0 ? <span className="text-stone-500">no enquiries</span> : mixEntries.map(([k, v]) => k === "none"
                  ? <span key={k} className="rounded bg-red-100 px-1.5 py-0.5 text-[12px] font-semibold text-red-700">Unassigned {v}</span>
                  : <span key={k} className="rounded bg-stone-100 px-1.5 py-0.5 text-[12px] font-semibold">{mgrName.get(parseInt(k, 10)) ?? "?"} {v}</span>)}
              </div>
            </div>
          </div>

          <div className={lab}>Industry</div>
          <form action={setIndustry} className="flex items-center gap-2">
            <input type="hidden" name="id" value={id} />
            <select name="industry" defaultValue={c.industry ?? ""} className="rounded-lg border border-stone-300 bg-white px-2 py-1.5 text-[14px]">
              <option value="">— industry —</option>
              {INDUSTRIES.map((i) => <option key={i}>{i}</option>)}
            </select>
            <button className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-[13px] hover:bg-stone-50">Save</button>
          </form>

          <div className={lab}>Location</div>
          <div className="pt-1">{place || "NA"}</div>

          <div className={lab}>GSTIN</div>
          <div className="pt-1">{c.gst_no || "NA"}</div>

          <div className={lab}>Contacts · {contacts.length}</div>
          <div>
            <div className="grid gap-x-8 gap-y-2 sm:grid-cols-2">
              {contacts.map((p, i) => (
                <div key={i}>
                  <div className="font-semibold">{p.name ?? "—"} <span className="font-normal">{p.designation}</span></div>
                  <div className="text-[13px]">{[p.phone, p.phone2].filter(Boolean).join(" · ") || "no phone"}</div>
                  <div className="text-[13px]">{[p.email, p.email2].filter(Boolean).join(" · ") || "no email"}</div>
                </div>
              ))}
              {contacts.length === 0 && <div className="pt-1 text-stone-500">No contacts yet.</div>}
            </div>
            <ContactUpload clientId={id} />
            <AddContact clientId={id} back={`/clients/${id}`} />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { l: "Total invoiced", v: tot && tot.n ? inrShort(tot.billed) : "—", h: `${tot?.n ?? 0} invoice${tot?.n === 1 ? "" : "s"}` },
          { l: "Outstanding", v: tot && tot.open > 0 ? inrShort(tot.open) : "Nil", h: tot && tot.open > 0 ? "not received yet" : "nothing pending in Tally" },
          { l: "Last order", v: co?.last_order ? fmtDate(co.last_order) : "—", h: ago(lastDays) },
          { l: "Enquiries", v: String(enquiries.length), h: `${co?.open_enq ?? 0} open now` },
        ].map((m) => (
          <div key={m.l} className={box}>
            <div className="text-[11px] font-extrabold uppercase tracking-wide">{m.l}</div>
            <div className="mt-0.5 text-2xl font-semibold tabular-nums">{m.v}</div>
            <div className="text-[12px] text-stone-700">{m.h}</div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {([["all", "All", nNew + nJob], ["new", "New rolls", nNew], ["job", "Job work", nJob]] as const).map(([v, label, n]) => (
          <Link key={v} href={segHref(v)} className={`rounded-md border px-4 py-1.5 text-sm font-semibold ${show === v ? "border-red-600 bg-red-600 text-white" : "border-stone-300 bg-white text-stone-900 hover:border-red-400"}`}>{label} <span className="tabular-nums opacity-80">{n}</span></Link>
        ))}
      </div>

      <OrdersStrip clientId={id} list work={show === "all" ? undefined : show} />

      <div className={box}>
        <div className="mb-1.5 text-[12px] font-extrabold uppercase tracking-wide">Latest enquiries{show === "new" ? " · new rolls" : show === "job" ? " · job work" : ""}</div>
        {latest.length === 0 ? <div className="text-[13px] text-stone-600">No enquiries yet.</div> : (
          <div className="divide-y divide-stone-200 text-[13px]">
            {latest.map((r) => (
              <Link key={r.id} href={`/enquiries/${r.id}`} className="grid grid-cols-[5.5rem_minmax(0,1fr)_6rem_8rem] items-center gap-2 py-1.5 hover:bg-stone-50">
                <span className="font-semibold">{r.d ? fmtDate(r.d) : "—"}</span>
                <span className="min-w-0 truncate">{r.rollers ?? "Enquiry"}</span>
                <span className="font-semibold">{r.nr ? "New roll" : "Job work"}</span>
                <span><StageBadge stage={r.stage} /></span>
              </Link>
            ))}
          </div>
        )}
      </div>

      {jw && jw.challans > 0 && (
        <Link href={`/jobwork/${id}`} className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-xl border border-stone-300 bg-white px-4 py-2.5 text-sm hover:border-red-400">
          <span className="text-[11px] font-bold uppercase tracking-wider">Jobwork</span>
          <span><b className={jw.pending ? "text-red-700" : ""}>{jw.pending}</b> rollers inside</span>
          <span>{jw.challans} challans in all</span>
          <span className="ml-auto font-semibold text-red-700">Open jobwork →</span>
        </Link>
      )}

      {/* the main tracker itself, for this company only: the same rows and columns as the dashboard */}
      {show !== "job" && nNew > 0 ? <div><h2 className="mb-1 text-lg font-semibold text-stone-950">New roll transactions · enquiry to payment</h2>{embed("new_roll")}</div> : null}
      {show !== "new" && nJob > 0 ? <div><h2 className="mb-1 text-lg font-semibold text-stone-950">Job work transactions · enquiry to payment</h2>{embed("jobwork")}</div> : null}
      {nNew + nJob === 0 ? embed("") : null}

      <details className={box}>
        <summary className="cursor-pointer text-[13px] font-extrabold uppercase tracking-wide">Company settings: name, other names, merge</summary>
        {first(sp.merge) && <div className="mt-3 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-2 text-[13px] font-medium text-emerald-900">{first(sp.merge)}</div>}
        <div className="mt-3 space-y-4 text-sm">
          <form action={renameClient} className="flex flex-wrap items-center gap-2">
            <input type="hidden" name="id" value={id} />
            <span className="w-28 font-semibold">Name</span>
            <input name="name" defaultValue={c.name ?? ""} className="w-96 max-w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5" />
            <button className="rounded-lg border border-stone-300 px-2.5 py-1.5 hover:bg-stone-50">Save name</button>
            <span className="text-[12px]">{c.in_tally ? `Tally calls it "${c.tally_name || c.name}"; that spelling is remembered for matching.` : "Old enquiries and quotations will show the new name."}</span>
          </form>
          <div>
            <div className="mb-1 font-semibold">Other names of this company</div>
            <div className="flex flex-wrap items-center gap-2">
              {aliases.length === 0 && <span className="text-stone-500">None yet.</span>}
              {aliases.map((a) => (
                <form key={a.id} action={removeAlias} className="inline-flex items-center gap-1 rounded-full bg-stone-100 py-0.5 pl-2.5 pr-1 text-[13px]">
                  <input type="hidden" name="id" value={id} /><input type="hidden" name="alias_id" value={a.id} />
                  {a.alias}<button title="Remove this name" className="rounded-full px-1.5 hover:bg-stone-200 hover:text-red-700">×</button>
                </form>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-x-6 gap-y-2">
              <form action={addAlias} className="flex items-center gap-2">
                <input type="hidden" name="id" value={id} />
                <input name="alias" placeholder="Add another name" className="w-72 max-w-full rounded-lg border border-stone-300 px-2.5 py-1.5" />
                <button className="rounded-lg border border-stone-300 px-2.5 py-1.5 hover:bg-stone-50">Add</button>
              </form>
              <form action={mergeIntoThis} className="flex items-center gap-2">
                <input type="hidden" name="id" value={id} />
                <input name="other" list="merge-names" autoComplete="off" placeholder="Same company listed twice? Type the other one" className="w-80 max-w-full rounded-lg border border-stone-300 px-2.5 py-1.5" />
                <datalist id="merge-names">{allNames.map((n) => <option key={n.name} value={n.name} />)}</datalist>
                <button className="rounded-lg border border-stone-300 px-2.5 py-1.5 hover:bg-stone-50">Merge into this</button>
              </form>
            </div>
          </div>
        </div>
      </details>
    </div>
  );
}
