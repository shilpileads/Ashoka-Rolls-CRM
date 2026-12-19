import type { ReactNode } from "react";
import Link from "@/components/NoPrefetchLink";
import type { Profile } from "@/lib/deskCompany";
import { saveCompanyDesk } from "@/lib/deskActions";
import { INDUSTRIES } from "@/lib/industry";
import { INDIA_STATES } from "@/lib/indiaStates";
import { inrShort } from "@/lib/estimate";
import { fmtDate } from "@/components/ui";
import AddContact from "@/components/AddContact";
import ContactUpload from "@/components/ContactUpload";
import CompanyManagerSelect from "@/components/CompanyManagerSelect";
import SavedToast from "@/components/desk/SavedToast";

const LABEL = "pt-1.5 text-[11px] font-bold uppercase tracking-wide text-stone-500";
const IN = "w-full rounded-lg border border-stone-300 bg-white px-2.5 py-1.5 text-[14px] text-stone-900 focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-300";

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[8.5rem_minmax(0,1fr)] items-start gap-x-3 border-b border-stone-100 py-2 text-[14px] text-stone-900 last:border-0">
      <div className={LABEL}>{label}</div>
      <div>{children}</div>
    </div>
  );
}

function Kpi({ label, value, hint, tone, href }: { label: string; value: ReactNode; hint?: ReactNode; tone?: "red" | "green"; href?: string }) {
  const inner = (
    <div className={`h-full rounded-xl border bg-white px-5 py-4 ${href ? "hover:border-red-400" : ""} ${tone === "red" ? "border-red-300" : "border-stone-200"}`}>
      <div className="text-[11px] font-bold uppercase tracking-wide text-stone-500">{label}</div>
      <div className={`mt-0.5 text-[22px] font-semibold leading-tight tabular-nums ${tone === "red" ? "text-red-700" : tone === "green" ? "text-emerald-700" : "text-stone-900"}`}>{value}</div>
      {hint ? <div className="mt-0.5 text-[12px] leading-snug text-stone-600">{hint}</div> : null}
    </div>
  );
  return href ? <Link href={href} className="block">{inner}</Link> : inner;
}

const ago = (iso: string | null) => {
  if (!iso) return "";
  const d = Math.round((Date.now() - new Date(iso.slice(0, 10) + "T00:00:00").getTime()) / 86400000);
  if (d < 0) return "";
  if (d === 0) return "today";
  if (d < 31) return `${d} day${d === 1 ? "" : "s"} ago`;
  if (d < 365) return `${Math.round(d / 30.4)} months ago`;
  const y = Math.floor(d / 365.25); return `${y} year${y > 1 ? "s" : ""} ago`;
};

/** The company at a glance: who it is, who deals with it, where it is, who to call; then the key numbers. Every typed field can be changed and saved in one go. */
export default function CompanyProfile({ p, managers, saved, err, bare }: { p: Profile; managers: { id: number; name: string }[]; saved?: boolean; err?: string; bare?: boolean }) {
  const gst = p.gst_no ?? p.addresses.map((a) => a.gst_no).find(Boolean) ?? "";
  const state = p.state ?? p.addresses.map((a) => a.state).find(Boolean) ?? "";
  const stateList = state && !INDIA_STATES.includes(state) ? [state, ...INDIA_STATES] : INDIA_STATES;
  const industries: string[] = p.industry && !(INDUSTRIES as readonly string[]).includes(p.industry) ? [p.industry, ...INDUSTRIES] : [...INDUSTRIES];
  const address = p.address ?? p.addresses.find((a) => a.id === 0)?.address ?? "";
  const otherAddr = p.addresses.filter((a) => a.id > 0);
  return (
    <>
      <SavedToast show={!!saved} text="Saved" />
      {err ? <div className="mb-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[14px] font-medium text-red-800">{err}</div> : null}
      <div className={`grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] ${bare ? "" : "mb-3 rounded-2xl border border-stone-300 bg-white p-5 shadow-[0_1px_2px_rgba(28,25,23,0.06)]"}`}>
        {/* about */}
        <div>
          <h2 className="mb-1 text-[12px] font-extrabold uppercase tracking-wider text-stone-700">About</h2>
          <Row label="Client or lead">
            <span className={`inline-block rounded-full px-2.5 py-0.5 text-[12.5px] font-bold ${p.client ? "bg-emerald-100 text-emerald-900" : "bg-sky-100 text-sky-900"}`}>{p.client ? "Client" : "Lead"}</span>
            {p.active !== null ? <span className={`ml-2 inline-block rounded-full px-2.5 py-0.5 text-[12.5px] font-bold ${p.active ? "bg-emerald-50 text-emerald-800" : "bg-stone-200 text-stone-700"}`}>{p.active ? "Active" : "Dormant"}</span> : null}
            <span className="ml-2 text-[12px] text-stone-500">{p.client ? "an existing client (in Tally)" : "not an existing client yet"}</span>
          </Row>
          <Row label="Sales manager">
            <CompanyManagerSelect clientId={p.id} company={p.name} current={p.manager_id} second={p.second_id} managers={managers} counts={p.mgrMix} total={p.mgrTotal} />
          </Row>

          <form action={saveCompanyDesk}>
            <input type="hidden" name="id" value={p.id} />
            <Row label="Company name"><input name="name" defaultValue={p.name} required minLength={2} className={IN} /></Row>
            <Row label="Also known as"><input name="aka" defaultValue={p.aka} placeholder="shown in the app only; documents carry the company name above" className={IN} /></Row>
            <Row label="Industry">
              <select name="industry" defaultValue={p.industry ?? ""} className={IN}>
                <option value="">Choose...</option>
                {industries.map((i) => <option key={i}>{i}</option>)}
              </select>
            </Row>
            <Row label="Market">
              <select name="market" defaultValue={p.market ?? ""} className={IN}>
                <option value="">Not set</option><option>Domestic</option><option>Export</option>
              </select>
            </Row>
            <Row label="Served from">
              <select name="served" defaultValue={p.served_from === "Ahmedabad" || p.served_from === "Ghaziabad" ? p.served_from : ""} className={IN}>
                <option value="">Not set</option><option>Ahmedabad</option><option>Ghaziabad</option>
              </select>
              <div className="mt-1 text-[12px] text-stone-500">Companies invoiced from both units show both on the Companies list.</div>
            </Row>
            <Row label="Address"><textarea name="address" defaultValue={address} rows={2} placeholder="Street, area, pin code" className={IN} /></Row>
            <Row label="City"><input name="city" defaultValue={p.city ?? ""} className={IN} /></Row>
            <Row label="State">
              <select name="state" defaultValue={state} className={IN}>
                <option value="">Not set</option>
                {stateList.map((s) => <option key={s}>{s}</option>)}
              </select>
            </Row>
            <Row label="GST number">
              <input name="gst_no" defaultValue={gst} maxLength={20} placeholder="15 characters, e.g. 24ABCDE1234F1Z5" className={`${IN} uppercase tabular-nums`} />
            </Row>
            <Row label="Party code"><input name="party_code" defaultValue={p.party_code ?? ""} className={IN} /></Row>
            <Row label="Notes"><textarea name="notes" defaultValue={p.notes ?? ""} rows={2} className={IN} /></Row>
            <div id="save-details" className="flex flex-wrap items-center gap-3 pt-3">
              <button className="rounded-lg bg-red-600 px-5 py-2 text-[14px] font-semibold text-white hover:bg-red-700">Save details</button>
              {saved ? <span className="rounded-lg bg-emerald-100 px-3 py-1.5 text-[14px] font-bold text-emerald-900">✓ Saved</span> : <span className="text-[12px] text-stone-500">Changes show everywhere in the app.</span>}
            </div>
          </form>

          {otherAddr.length ? (
            <div className="mt-4 border-t border-stone-100 pt-3">
              <div className={LABEL}>Other addresses saved</div>
              <div className="mt-1 space-y-1.5 text-[13.5px] leading-snug text-stone-800">
                {otherAddr.map((a) => (
                  <div key={a.id}>{[a.address, a.city, a.state].filter(Boolean).join(", ")}{a.gst_no ? <span className="ml-2 text-[12.5px] text-stone-500">GST {a.gst_no}</span> : null}</div>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        {/* contacts */}
        <div>
          <h2 className="mb-1 text-[12px] font-extrabold uppercase tracking-wider text-stone-700">Contacts · {p.contacts.length}</h2>
          {p.contacts.length === 0 ? <div className="py-2.5 text-[14px] text-stone-500">No contacts saved yet.</div> : (
            <div className="grid gap-2 sm:grid-cols-2">
              {p.contacts.map((c, i) => (
                <div key={i} className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-[13.5px] leading-snug">
                  <div className="font-semibold text-stone-900">{c.name ?? "—"}{c.designation ? <span className="font-normal text-stone-600"> · {c.designation}</span> : null}</div>
                  <div className="text-stone-800">{[c.phone, c.phone2].filter(Boolean).join(" · ") || <span className="text-stone-400">no phone</span>}</div>
                  <div className="break-all text-stone-800">{[c.email, c.email2].filter(Boolean).join(" · ") || <span className="text-stone-400">no email</span>}</div>
                </div>
              ))}
            </div>
          )}
          <div className="mt-3 space-y-2">
            <ContactUpload clientId={p.id} />
            <AddContact clientId={p.id} back={`/desk/companies/${p.id}`} />
          </div>
        </div>
      </div>

    </>
  );
}

/** The six key numbers of the company, always visible at the top. */
export function CompanyKpis({ p }: { p: Profile }) {
  const k = p.kpis;
  const q = `?company=${p.id}`;
  return (
    <>
      <div className="mb-12 mt-2 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <Kpi label="Total invoiced" value={k.ninv ? inrShort(k.billed) : "—"} hint={`${k.ninv} invoice${k.ninv === 1 ? "" : "s"}`} />
        <Kpi label="Outstanding" value={k.due > 0 ? inrShort(k.due) : "Nil"} tone={k.due > 0 ? "red" : "green"} hint={k.due > 0 ? "not received yet" : "nothing pending"} />
        <Kpi label="Last PO" value={k.last_po ? fmtDate(k.last_po) : "—"} hint={k.last_po ? [k.po_no, k.po_value ? inrShort(k.po_value) : null].filter(Boolean).join(" · ") || ago(k.last_po) : "no PO yet"} />
        <Kpi label="Last enquiry" value={k.last_enq ? fmtDate(k.last_enq) : "—"} hint={ago(k.last_enq) || "no enquiry yet"} />
        <Kpi label="Enquiries" value={k.nenq} hint={`${k.nopen} open now`} href={`/desk/enquiries${q}`} />
        <Kpi label="Quotation pending" value={k.npending} tone={k.npending ? "red" : undefined} hint={k.npending ? "waiting for a quotation" : "none waiting"} href={`/desk/enquiries${q}`} />
      </div>
    </>
  );
}
