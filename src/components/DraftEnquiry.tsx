"use client";
import { useEffect, useState } from "react";
import CompanyBox from "@/components/CompanyBox";
import Link from "next/link";
import RollForm from "@/components/RollForm";
import type { RollOptions } from "@/lib/rollOptions";
import type { AddrHint } from "@/lib/addressHints";

type RollInit = Record<string, unknown>;
interface Addr { id: number; address: string | null; city: string | null; state: string | null }

/** The company's addresses to choose from, or type a new one: it is saved on the company and goes on the enquiry and quotation. */
function AddressPick({ addresses, hints, preset }: { addresses: Addr[]; hints: AddrHint[]; preset?: { street?: string | null; city: string | null; state: string | null } }) {
  const same = (a: string | null | undefined, b: string | null | undefined) => (a ?? "").toLowerCase().replace(/[^a-z]/g, "") === (b ?? "").toLowerCase().replace(/[^a-z]/g, "");
  const known = preset?.city ? addresses.find((a) => same(a.city, preset.city)) : undefined;
  const [sel, setSel] = useState<string>("");
  const val = sel || (known ? String(known.id) : preset?.city ? "new" : addresses[0] ? String(addresses[0].id) : hints[0] ? "h0" : "new");
  const label = (a: Addr) => [a.address, a.city, a.state].filter(Boolean).join(", ");
  const hint = val.startsWith("h") ? hints[parseInt(val.slice(1), 10)] : undefined;
  const typing = val === "new" || !!hint;
  const fill = hint ?? preset;
  return (
    <div className="mt-2">
      <div className="mb-1 text-[11px] font-bold uppercase tracking-wide text-stone-600">Address</div>
      {(addresses.length > 0 || hints.length > 0) && (
        <select name={hint ? undefined : "address_id"} value={val} onChange={(e) => setSel(e.target.value)} className="w-full rounded-md border border-stone-300 bg-white px-2 py-1.5 text-[13px]">
          {addresses.map((a) => <option key={a.id} value={a.id}>{label(a)}</option>)}
          {hints.map((h, i) => <option key={`h${i}`} value={`h${i}`}>{[h.address, h.city, h.state].filter(Boolean).join(", ")} (from {h.from})</option>)}
          <option value="new">+ A different address…</option>
        </select>
      )}
      {hint && <input type="hidden" name="address_id" value="new" />}
      {typing && (
        <div key={val} className={`grid gap-2 md:grid-cols-3 ${addresses.length || hints.length ? "mt-1.5" : ""}`}>
          <input name="new_address" defaultValue={(hint ? hint.address : preset?.street) ?? ""} placeholder="Street / plant address" className="rounded-md border border-stone-300 bg-white px-2 py-1.5 text-[13px] md:col-span-3" />
          <input name="new_city" defaultValue={fill?.city ?? ""} placeholder="Town" className="rounded-md border border-stone-300 bg-white px-2 py-1.5 text-[13px]" />
          <input name="new_state" defaultValue={fill?.state ?? ""} placeholder="State" className="rounded-md border border-stone-300 bg-white px-2 py-1.5 text-[13px]" />
        </div>
      )}
    </div>
  );
}
interface Props {
  mid: string; subject: string; clientId: number | null; clientName: string | null; guessCompany: string;
  defaults: { clientRef: string; date: string; work: string; kind: string; managerId: string; source?: string };
  managers: { id: number; name: string }[]; options: RollOptions; rolls: RollInit[];
  action: (f: FormData) => void | Promise<void>;
  manual?: { clientNames: string[]; sources: string[]; defaultSource?: string; contact?: { name?: string | null; email?: string | null; phone?: string | null } };   // an enquiry typed in by hand rather than made from a mail
  cancelHref?: string; extra?: React.ReactNode; autoRead?: boolean; addresses?: Addr[]; hints?: AddrHint[]; preset?: { street?: string | null; city: string | null; state: string | null };
  clientStatus?: { in_tally: boolean; tally_name: string | null } | null; contactLine?: string; fitLine?: { verdict: string; why: string; industry: string | null } | null; industry?: string;
}
const inp = "w-full rounded-md border border-stone-300 bg-white px-2 py-1.5 text-[13px] text-stone-900";
const lab = "mb-1 text-[11px] font-bold uppercase tracking-wide text-stone-600";
const ADD = "__add__";

/** Nothing is saved until "Save enquiry". Every field is filled from the mail first and can be changed here. */
const TONE: Record<string, string> = { sky: "border-sky-500 bg-sky-50", amber: "border-amber-500 bg-amber-50", green: "border-emerald-500 bg-emerald-50" };
const Sec = ({ no, title, note, tone }: { no: string; title: string; note?: string; tone: "sky" | "amber" | "green" }) => (
  <div className={`mb-2 flex items-center gap-2 rounded-lg border-l-4 px-3 py-1.5 ${TONE[tone]}`}><span className="rounded bg-stone-900 px-1.5 text-[11px] font-bold text-white">{no}</span><span className="text-[14px] font-bold text-stone-950">{title}</span>{note && <span className="text-[12px] text-stone-700">{note}</span>}</div>
);

export default function DraftEnquiry({ mid, subject, clientId, clientName, guessCompany, defaults, managers, options, rolls: rolls0, action, manual, cancelHref, extra, autoRead, hints: hints0, clientStatus, contactLine, addresses, preset, fitLine, industry }: Props) {
  const [work, setWork] = useState(defaults.work === "new_roll" ? "new_roll" : "jobwork");
  const [kind, setKind] = useState(options.workKinds.includes(defaults.kind) ? defaults.kind : defaults.kind ? ADD : "");
  const [kindNew, setKindNew] = useState(options.workKinds.includes(defaults.kind) ? "" : defaults.kind);
  const [rolls, setRolls] = useState<{ key: number; init?: RollInit }[]>(() => (rolls0.length ? rolls0 : [{}]).map((r, i) => ({ key: i, init: rolls0.length ? r : undefined })));
  const [next, setNext] = useState(rolls0.length + 1);
  // a drawing that shows several rolls adds a block for each extra roll, right below the block that read it
  const addAfter = (key: number, list: RollInit[]) => {
    setRolls((p) => {
      const at = p.findIndex((x) => x.key === key);
      const add = list.map((init, i) => ({ key: next + i, init }));
      return [...p.slice(0, at + 1), ...add, ...p.slice(at + 1)];
    });
    setNext((n) => n + list.length);
  };
  const [flags, setFlags] = useState(false);
  // a mail with drawings: read them all as soon as the page opens (a drawing is read once and remembered)
  const nDraw = rolls0.filter((r) => (r as { drawing_href?: string }).drawing_href).length;
  useEffect(() => {
    if (!autoRead || !nDraw) return;
    const t = setTimeout(() => window.dispatchEvent(new CustomEvent("read-all-drawings")), 1200);
    return () => clearTimeout(t);
  }, [autoRead, nDraw]);
  // the people already recorded for the company being typed
  const [company, setCompany] = useState(clientId && clientName ? clientName : guessCompany);
  const [change, setChange] = useState<"rename" | "new">(clientStatus?.in_tally ? "new" : "rename");
  const [info, setInfo] = useState<{ id: number; name: string; in_tally: boolean; tally_name: string | null } | null>(null);
  const [addrs, setAddrs] = useState<Addr[]>(addresses ?? []);
  const [hints, setHints] = useState<AddrHint[]>(hints0 ?? []);
  const [people, setPeople] = useState<{ id: number; name: string | null; designation: string | null; email: string | null; phone: string | null }[]>([]);
  useEffect(() => {
    if (!manual) return;
    const n = company.trim();
    if (n.length < 3) { setPeople([]); setInfo(null); setAddrs([]); setHints([]); return; }
    const t = setTimeout(() => { fetch(`/api/contacts?name=${encodeURIComponent(n)}`).then((r) => r.json()).then((d) => { setPeople(d.people ?? []); setInfo(d.info ?? null); setAddrs(d.addresses ?? []); setHints(d.hints ?? []); }).catch(() => { setPeople([]); setInfo(null); setAddrs([]); setHints([]); }); }, 250);
    return () => clearTimeout(t);
  }, [company, manual]);
  const kindText = work === "jobwork" ? (kind === ADD ? kindNew : kind) : "";

  return (
    <form id="enquiry-form" action={action} className="space-y-5">
      <input type="hidden" name="email" value={mid} />
      <input type="hidden" name="subject" value={subject} />
      <input type="hidden" name="work" value={work} />
      <input type="hidden" name="roll_count" value={rolls.length} />
      {clientId ? <input type="hidden" name="client_id" value={clientId} /> : manual && info ? <input type="hidden" name="client_id" value={info.id} /> : null}
      {extra}
      {industry ? <input type="hidden" name="industry" value={industry} /> : null}

      <Sec no="A" tone="sky" title="Company and contact" note="who sent it, where, and who looks after it" />
      <div className="grid gap-3 md:grid-cols-4">
        {fitLine && (
          <div className={`md:col-span-4 flex flex-wrap items-center gap-2 rounded-md px-3 py-2 text-[13px] ${fitLine.verdict === "yes" ? "bg-emerald-50 text-emerald-900" : fitLine.verdict === "maybe" ? "bg-amber-50 text-amber-950" : "bg-red-50 text-red-900"}`}>
            <b>{fitLine.verdict === "yes" ? "A real enquiry for us" : fitLine.verdict === "maybe" ? "Maybe for us" : "Probably not for us"}</b>
            <span>{fitLine.why}</span>{fitLine.industry && <span className="rounded-full bg-white/70 px-2 py-0.5 text-[11px] font-semibold">{fitLine.industry}</span>}
          </div>
        )}
        <div className="md:col-span-2">
          <div className={lab}>Company</div>
          {clientId
            ? <>
                <CompanyBox name="new_client_name" value={company} onChange={setCompany} className={`${inp} font-semibold`} />
                {guessCompany && guessCompany.trim().toLowerCase() !== company.trim().toLowerCase() && (
                  <button type="button" onClick={() => setCompany(guessCompany)} className="mt-1 text-[12px] text-sky-800 underline">The mail says "{guessCompany}": use this</button>
                )}
                {company.trim().toLowerCase() !== (clientName ?? "").trim().toLowerCase() && company.trim() && (
                  <div className="mt-1 space-y-0.5 rounded-md bg-stone-100 px-2 py-1.5 text-[12px] text-stone-900">
                    {!clientStatus?.in_tally && <label className="flex items-center gap-1.5"><input type="radio" name="company_change" value="rename" checked={change === "rename"} onChange={() => setChange("rename")} />Same company, spelt wrong: rename "{clientName}" to this</label>}
                    <label className="flex items-center gap-1.5"><input type="radio" name="company_change" value="new" checked={change === "new" || !!clientStatus?.in_tally} onChange={() => setChange("new")} />A different company: add it as a new one</label>
                  </div>
                )}
                {clientStatus && (clientStatus.in_tally
                  ? <div className="mt-1 rounded-md bg-emerald-50 px-2 py-1 text-[12px] text-emerald-900"><b>Existing client</b> — in Tally as <b>{clientStatus.tally_name || clientName}</b></div>
                  : <div className="mt-1 rounded-md bg-amber-50 px-2 py-1 text-[12px] text-amber-900"><b>Lead</b> — in our records, not yet in Tally</div>)}
                {contactLine && <div className="mt-1 text-[12px] text-stone-600">Contact: {contactLine}</div>}
              </>
            : <>
                <CompanyBox name="new_client_name" value={company} onChange={setCompany} placeholder="Start typing: pick the company, or type a new name" className={inp} />
                {manual && company.trim().length >= 3 && (info ? (
                  info.in_tally
                    ? <div className="mt-1 rounded-md bg-emerald-50 px-2 py-1 text-[12px] text-emerald-900"><b>Existing client</b> {info.name.toLowerCase() !== company.trim().toLowerCase() ? <>({info.name}) </> : null}— in Tally as <b>{info.tally_name || info.name}</b></div>
                    : <div className="mt-1 rounded-md bg-amber-50 px-2 py-1 text-[12px] text-amber-900"><b>Lead</b> {info.name.toLowerCase() !== company.trim().toLowerCase() ? <>({info.name}) </> : null}— in our records, not yet in Tally</div>
                ) : <div className="mt-1 rounded-md bg-stone-100 px-2 py-1 text-[12px] text-stone-700"><b>New company</b> — will be added as a lead</div>)}
                {!manual && company.trim() && <div className="mt-1 rounded-md bg-stone-100 px-2 py-1 text-[12px] text-stone-700"><b>New company</b> — will be added as a lead</div>}
                {!manual && contactLine && <div className="mt-1 text-[12px] text-stone-600">Contact: {contactLine}</div>}
              </>}
          <AddressPick key={addrs.map((a) => a.id).join(",") + "|" + hints.length} addresses={addrs} hints={hints} preset={preset} />
        </div>
        <div>
          <div className={lab}>Client&apos;s own enquiry number</div>
          <input name="client_ref" defaultValue={defaults.clientRef} placeholder="if they gave one" className={inp} />
        </div>
        <div>
          <div className={lab}>Received on</div>
          <input name="enquiry_date" type="date" defaultValue={defaults.date} className={inp} />
        </div>
        {!manual && (
          <div>
            <div className={lab}>Source</div>
            <select name="source" defaultValue={defaults.source ?? "Email"} className={inp}>{["Email", "Exhibition", "Verbal (told to sales manager)", "WhatsApp", "Phone call", "Visit / walk-in", "Reference", "Website", "IndiaMART", "Other"].map((x) => <option key={x}>{x}</option>)}</select>
          </div>
        )}
        <div>
          <div className={lab}>Sales manager</div>
          <select name="sales_manager_id" defaultValue={defaults.managerId} className={inp}>
            <option value="">Assign later</option>
            {managers.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </div>
        <div>
          <div className={lab}>Assigned on</div>
          <input name="assigned_date" type="date" defaultValue={defaults.managerId ? defaults.date : ""} className={inp} />
        </div>
      </div>

      {manual && (
        <div className="grid gap-3 md:grid-cols-4">
          <div><div className={lab}>Source</div><select name="source" defaultValue={manual.defaultSource ?? "Email"} className={inp}>{manual.sources.map((x) => <option key={x}>{x}</option>)}</select></div>
          {people.length > 0 && (
            <div className="md:col-span-4 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2">
              <div className={lab}>People we already have at this company — tick who this enquiry is from or should be copied (the first ticked is the main contact)</div>
              <div className="mt-1 grid gap-1 md:grid-cols-2">
                {people.map((p) => (
                  <label key={p.id} className="flex cursor-pointer items-start gap-2 rounded-md bg-white px-2 py-1.5 text-[12.5px] hover:bg-emerald-50">
                    <input type="checkbox" name="contact_ids" value={p.id} className="mt-0.5 accent-red-600" />
                    <span><b className="text-stone-900">{p.name || "(no name)"}</b>{p.designation ? <span className="text-stone-600"> · {p.designation}</span> : null}<br /><span className="text-stone-600">{[p.email, p.phone].filter(Boolean).join(" · ") || "no email or phone"}</span></span>
                  </label>
                ))}
              </div>
              <div className="mt-1 text-[11px] text-stone-600">Not on the list? Add them below.</div>
            </div>
          )}
          <div><div className={lab}>{people.length ? "Add someone new: name" : "Contact name"}</div><input name="contact_name" defaultValue={manual.contact?.name ?? ""} className={inp} /></div>
          <div><div className={lab}>Contact email</div><input name="contact_email" type="email" defaultValue={manual.contact?.email ?? ""} className={inp} /></div>
          <div><div className={lab}>Contact phone</div><input name="contact_phone" defaultValue={manual.contact?.phone ?? ""} className={inp} /></div>
        </div>
      )}

      <Sec no="B" tone="amber" title="Type of work" note="new roll or jobwork, and what kind" />
      <div>
        <div className={lab}>Type of work</div>
        <div className="flex flex-wrap items-center gap-2">
          {[{ v: "new_roll", l: "New roll" }, { v: "jobwork", l: "Jobwork" }].map((o) => (
            <button type="button" key={o.v} onClick={() => setWork(o.v)}
              className={`rounded-full border px-3 py-1 text-[13px] font-medium ${work === o.v ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white text-stone-800 hover:border-stone-600"}`}>{o.l}</button>
          ))}
          {work === "jobwork" && (
            <>
              <select name="work_kind" value={kind} onChange={(e) => setKind(e.target.value)} className={inp + " !w-64"}>
                <option value="">Kind of jobwork…</option>
                {options.workKinds.map((k) => <option key={k} value={k}>{k}</option>)}
                <option value={ADD}>+ Add new…</option>
              </select>
              {kind === ADD && <input name="work_kind_new" value={kindNew} onChange={(e) => setKindNew(e.target.value)} placeholder="Type the kind of work" className={inp + " !w-56"} />}
            </>
          )}
        </div>
      </div>

      {!autoRead && rolls.some((r) => (r.init as { drawing_href?: string } | undefined)?.drawing_href) && (
        <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("read-all-drawings"))} className="self-start text-[12px] text-sky-700 underline hover:text-sky-900">Read all the drawings with AI</button>
      )}
      <Sec no="C" tone="green" title="Rolls" note="each roller with its sizes, coating and drawing" />
      <div className="space-y-3">
        {rolls.map((r, i) => (
          <div key={r.key} className="rounded-xl border border-stone-300 bg-white p-3">
            <div className="mb-2 flex items-center justify-between">
              <div className="text-[12px] font-bold uppercase tracking-wide text-stone-700">Roll {i + 1}</div>
              {rolls.length > 1 && <button type="button" onClick={() => setRolls((p) => p.filter((x) => x.key !== r.key))} className="text-[12px] text-red-700 underline">Remove this roll</button>}
            </div>
            <RollForm bare prefix={`r${i}_`} controlled={{ work, kind: kindText }} work={work} kind={kindText} options={options} initial={r.init as never} onMoreRolls={(list) => addAfter(r.key, list as RollInit[])} showFlags={flags} />
          </div>
        ))}
        <button type="button" onClick={() => { setRolls((p) => [...p, { key: next }]); setNext((n) => n + 1); }}
          className="rounded-lg border border-dashed border-stone-400 px-3 py-1.5 text-[13px] font-medium text-red-700 hover:bg-red-50">+ Add another roll</button>
      </div>

      <div className="flex items-center gap-3 border-t border-stone-200 pt-4">
        <button className="rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-red-700">Save enquiry</button>
        {manual && <button name="next" value="quote" className="rounded-xl border border-red-600 bg-white px-5 py-2.5 text-sm font-semibold text-red-700 hover:bg-red-50">Save and make quotation →</button>}
        <button type="button" onClick={() => setFlags((x) => !x)} className="text-sm text-stone-700 underline">{flags ? "Hide what is missing" : "Show what is missing"}</button>
        <Link href={cancelHref ?? "/mail"} className="text-sm text-stone-700 underline">Cancel, nothing is saved</Link>
      </div>
    </form>
  );
}
