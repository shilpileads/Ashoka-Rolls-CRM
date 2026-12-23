"use client";
import { useEffect, useState } from "react";

interface P { email: string; name: string | null; designation: string | null; on: boolean }

const split = (v: string) => v.split(/[,;\s]+/).map((x) => x.trim()).filter((x) => x.includes("@"));
const has = (v: string, e: string) => split(v).some((x) => x.toLowerCase() === e.toLowerCase());
const without = (v: string, e: string) => split(v).filter((x) => x.toLowerCase() !== e.toLowerCase()).join(", ");
const withEmail = (v: string, e: string) => (has(v, e) ? v : [...split(v), e].join(", "));

/**
 * To and Cc for the quotation mail: type any addresses, or press To / Cc beside any contact of the company (a contact with two emails has a line for each).
 * A contact added from the box under it lands in To straight away.
 */
export default function MailRecipients({ people, defaultTo, defaultCc = "" }: { people: P[]; defaultTo: string; defaultCc?: string }) {
  const [to, setTo] = useState(defaultTo);
  const [cc, setCc] = useState(defaultCc);
  useEffect(() => {
    const f = (e: Event) => { const em = String((e as CustomEvent).detail?.email ?? ""); if (em) setTo((t) => withEmail(t, em)); };
    window.addEventListener("mail-add-to", f);
    return () => window.removeEventListener("mail-add-to", f);
  }, []);
  const toggle = (e: string, which: "to" | "cc") => {
    if (which === "to") { setTo((t) => (has(t, e) ? without(t, e) : withEmail(t, e))); setCc((c) => without(c, e)); }
    else { setCc((c) => (has(c, e) ? without(c, e) : withEmail(c, e))); setTo((t) => without(t, e)); }
  };
  const btn = (on: boolean) => `rounded-md border px-2.5 py-0.5 text-[12px] font-semibold ${on ? "border-emerald-700 bg-emerald-600 text-white" : "border-stone-500 bg-white text-stone-950 hover:border-red-600 hover:text-red-700"}`;
  const inp = "w-full rounded-md border border-stone-400 bg-white px-3 py-1.5 text-[14px] text-stone-950";
  const group = (title: string, rows: P[]) => rows.length === 0 ? null : (
    <div>
      <div className="bg-stone-100 px-3 py-1 text-[10.5px] font-bold uppercase tracking-wider text-stone-950">{title}</div>
      {rows.map((p) => (
        <div key={p.email} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-stone-200 px-3 py-1.5 text-[13px] text-stone-950">
          <span className="font-semibold">{p.name ?? p.email}</span>
          {p.designation && <span>{p.designation}</span>}
          <span className="ml-auto">{p.email}</span>
          <button type="button" onClick={() => toggle(p.email, "to")} className={btn(has(to, p.email))}>To</button>
          <button type="button" onClick={() => toggle(p.email, "cc")} className={btn(has(cc, p.email))}>Cc</button>
        </div>
      ))}
    </div>
  );
  return (
    <div className="space-y-2">
      <div className="grid gap-2 md:grid-cols-2">
        <label className="text-[11px] font-bold uppercase tracking-wide text-stone-950">To<input name="to" value={to} onChange={(e) => setTo(e.target.value)} placeholder="type emails, or press To beside a contact below" className={inp + " mt-0.5 normal-case"} /></label>
        <label className="text-[11px] font-bold uppercase tracking-wide text-stone-950">Cc<input name="cc" value={cc} onChange={(e) => setCc(e.target.value)} placeholder="Cc (optional)" className={inp + " mt-0.5 normal-case"} /></label>
      </div>
      {people.length > 0 && (
        <div className="max-h-64 overflow-y-auto rounded-lg border border-stone-400">
          {group("On this enquiry", people.filter((p) => p.on))}
          {group("Others at the company", people.filter((p) => !p.on))}
        </div>
      )}
    </div>
  );
}
