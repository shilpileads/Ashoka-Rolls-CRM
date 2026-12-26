"use client";
import { useState } from "react";
import MailThreadChoice from "@/components/MailThreadChoice";
import { usePathname, useRouter } from "next/navigation";
import { approveByMd, markDone, savePhone, sendQuote, shareQuote, shareToken } from "@/lib/actions";
import { waText } from "@/lib/waMessage";
import type { BarData } from "@/lib/quoteBar";

const wa = (phone: string, text: string) => {
  let d = phone.replace(/\D/g, "");
  if (d.length === 10) d = "91" + d;
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
};
const btn = "rounded-md border border-stone-300 bg-white px-3.5 py-2 text-sm font-semibold text-stone-900 hover:border-stone-500 disabled:opacity-40";
const green = "rounded-md border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 disabled:opacity-40";
const hot = "rounded-md bg-red-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-40";
const Tick = ({ on }: { on: string | null }) => (on ? <span className="ml-1.5 text-[11px] font-bold text-emerald-700">✓ {on}</span> : null);

/** The five things done with a made quotation: download it, WhatsApp it to the manager and the MD, mark the MD's OK, mail it to the client. */
export default function QuoteActions({ d }: { d: BarData }) {
  const path = usePathname();
  const router = useRouter();
  const [day, setDay] = useState(new Date().toISOString().slice(0, 10));
  const [via, setVia] = useState("manager_whatsapp");
  const mark = async (what: "md" | "mgr" | "client") => { setBusy("mark"); await markDone(d.quoteId, what, via, day); setBusy(""); router.refresh(); };
  const back = `${path}?edit=${d.quoteId}`;
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [open, setOpen] = useState<"" | "client" | "mdphone" | "mgrphone">("");
  const canApprove = ["draft", "pending_approval", "changes_requested"].includes(d.status);
  const approved = ["approved", "with_manager", "sent"].includes(d.status);

  const whatsapp = async (who: "md" | "mgr") => {
    const person = who === "md" ? d.md : d.mgr;
    if (!person?.phone) { setOpen(who === "md" ? "mdphone" : "mgrphone"); return; }
    setBusy(who);
    const win = window.open("", "_blank"); // opened first so the browser allows it, filled in once the link is ready
    try {
      const token = await shareToken(d.quoteId);
      await shareQuote(d.quoteId, [who]);
      const origin = ["localhost", "127.0.0.1"].includes(window.location.hostname) || /^\d+\.\d+\.\d+\.\d+$/.test(window.location.hostname) ? d.linkBase : window.location.origin; // a phone cannot open "localhost", and WhatsApp will not make a bare IP address tappable
      const link = `${origin}/q/${token}`;
      const text = await waText(d.quoteId, who, link);
      router.refresh(); // the tick and the journey update right away
      if (win) win.location.href = wa(person.phone, text); else window.location.href = wa(person.phone, text);
      setErr("");
    } catch { win?.close(); setErr("This page is out of date (the app was updated while it was open). Press Ctrl+F5 to reload the page, then press the button again."); }
    setBusy("");
  };

  const PhoneForm = ({ who }: { who: "md" | "mgr" }) => {
    const p = who === "md" ? d.md : d.mgr;
    if (!p) return <div className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">{who === "md" ? "No MD is set up." : "This enquiry has no sales manager yet. Assign one in the tracker first."}</div>;
    return (
      <form action={savePhone} className="flex flex-wrap items-center gap-2 rounded-md bg-amber-50 px-3 py-2 text-sm">
        <input type="hidden" name="user_id" value={p.id} /><input type="hidden" name="back" value={back} />
        <span>WhatsApp number of {p.name}:</span>
        <input name="phone" placeholder="+91 98xxxxxxxx" className="w-44 rounded border border-stone-300 px-2 py-1" />
        <button className={btn}>Save number</button>
      </form>
    );
  };

  return (
    <div className="mb-3 space-y-2 rounded-xl border border-stone-300 bg-white p-3 shadow-sm">
      {err && <div className="rounded-md bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">{err}</div>}
      <div className="flex flex-wrap items-center gap-2">
        <a href={`/quotes/${d.quoteId}/pdf?dl=1`} download className={hot}>Download PDF</a>
        <button type="button" disabled={!!busy} onClick={() => whatsapp("mgr")} className={d.done.mgr ? green : btn} title="Opens WhatsApp to the sales manager with the message and the PDF link">{d.done.mgr ? "Send to sales manager again" : "Send to sales manager"}<Tick on={d.done.mgr} /></button>
        <button type="button" disabled={!!busy} onClick={() => whatsapp("md")} className={d.done.md ? green : btn} title="Opens WhatsApp to the MD with the message and the PDF link">{d.done.md ? "Send to MD again" : "Send to MD"}<Tick on={d.done.md} /></button>
        {approved
          ? <span className={green}>✓ MD approved{d.done.approved ? ` ${d.done.approved}` : ""}</span>
          : <form action={approveByMd}><input type="hidden" name="id" value={d.quoteId} /><input type="hidden" name="via" value="whatsapp" /><input type="hidden" name="back" value={back} /><button disabled={!canApprove} className={btn}>MD approved ✓</button></form>}
        <button type="button" onClick={() => setOpen(open === "client" ? "" : "client")} className={d.done.emailed || d.done.sent ? green : btn} title={approved ? "" : "Mark the MD's approval first"}>{d.done.emailed || d.done.sent ? "Draft email to client again" : "Draft email to client"}<Tick on={d.done.emailed ?? d.done.sent} /></button>
      </div>
      <details className="rounded-md border border-stone-200 bg-stone-50 px-3 py-1.5 text-[12.5px] text-stone-800">
        <summary className="cursor-pointer font-semibold">Already done outside the app? Tick it here, nothing is sent</summary>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1">on <input type="date" value={day} onChange={(e) => setDay(e.target.value)} className="rounded border border-stone-300 bg-white px-1.5 py-0.5" /></label>
          <button type="button" disabled={!!busy} onClick={() => mark("mgr")} className={d.done.mgr ? green : btn}>Sent to sales manager{d.done.mgr ? " ✓" : ""}</button>
          <button type="button" disabled={!!busy} onClick={() => mark("md")} className={d.done.md ? green : btn}>Sent to MD{d.done.md ? " ✓" : ""}</button>
          <span className="flex items-center gap-1">Client got it by
            <select value={via} onChange={(e) => setVia(e.target.value)} className="rounded border border-stone-300 bg-white px-1.5 py-0.5"><option value="manager_whatsapp">manager on WhatsApp</option><option value="manager_email">manager by mail</option><option value="manager_other">manager other</option><option value="email">our mail</option><option value="manual">other way</option></select>
            <button type="button" disabled={!!busy} onClick={() => mark("client")} className={d.done.sent ? green : btn}>Sent to client{d.done.sent ? " ✓" : ""}</button></span>
        </div>
      </details>
      {open === "mdphone" && <PhoneForm who="md" />}
      {open === "mgrphone" && <PhoneForm who="mgr" />}
      {open === "client" && (
        !approved ? <div className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">Press <b>MD approved</b> first.</div> : (
          <form action={sendQuote} className="space-y-2 rounded-lg border border-stone-200 p-3">
            <input type="hidden" name="id" value={d.quoteId} /><input type="hidden" name="back" value={back} />
            {!d.gmailOk && <div className="rounded-md bg-amber-50 p-2 text-xs text-amber-800">Gmail is not connected yet, so the mail cannot go from here.</div>}
            <div className="rounded-lg border border-stone-200">
              {d.people.map((p) => (
                <div key={p.id} className="flex items-center gap-3 border-t border-stone-100 px-3 py-1.5 text-[13px] first:border-0">
                  <select name={`r_${p.id}`} defaultValue={p.main ? "to" : p.on_enq ? "cc" : ""} className="rounded-md border border-stone-300 bg-white px-1.5 py-0.5 text-xs"><option value="">—</option><option value="to">To</option><option value="cc">Cc</option></select>
                  <span className="font-medium">{p.name ?? p.email}</span>{p.on_challan ? <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-900">on the challan</span> : null}{p.designation && <span className="text-xs text-stone-600">{p.designation}</span>}
                  <span className="ml-auto text-xs text-stone-600">{p.email}</span>
                </div>
              ))}
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              <input name="to" defaultValue={d.toDefault ?? ""} placeholder={d.people.length ? "Another To address (optional)" : "To"} className="rounded border border-stone-300 px-2 py-1.5 text-sm" />
              <input name="cc" defaultValue={d.ccDefault ?? ""} placeholder="Another Cc address (optional)" className="rounded border border-stone-300 px-2 py-1.5 text-sm" />
            </div>
            <MailThreadChoice defaultKey={d.threadDefault} fallbackSubject={d.subject}
              others={d.otherThreads.map((o) => ({ key: o.key, subject: o.subject, title: "", hint: `${o.subject}${o.about ? " · from " + o.about : ""}${o.sentAt ? " · " + new Date(o.sentAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : ""}` }))}
              options={d.threads.map((o) => ({ key: o.key, subject: o.subject, title: o.key === "client" ? "The client's newest mail" : "The earlier quotation thread", hint: `${o.subject}${o.about ? " · from " + o.about : ""}${o.sentAt ? " · " + new Date(o.sentAt).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : ""}` }))} />
            <textarea name="body" rows={7} defaultValue={d.body} className="w-full rounded border border-stone-300 px-2 py-1.5 text-sm" />
            <div className="rounded border border-stone-200 p-2 text-[12px] leading-snug" style={{ background: "#f2fcee", fontFamily: "verdana, sans-serif" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/mail-logo.png" alt="Ashoka Rolls" width={200} height={48} className="mb-1" />
              <div><b>Ashoka Rolls LLP</b> · www.ashokarolls.com</div>
              <div><b><u>Works (Unit-1)</u> :-</b> Block no. 304, Village-Chandana, Kheda- Dhola Road, Distt. - Kheda 387560 (Gujarat)</div>
              <div><b><u>Head Office cum Works (Unit-2)</u> :-</b> Plot No. 11, Site-2, Loni Road Industrial Area, Mohan Nagar, Ghaziabad-201007 (UP)</div>
            </div>
            <div className="rounded-md bg-amber-50 px-3 py-1.5 text-[12.5px] text-amber-900">This is a draft. Nothing goes until you press <b>Send email</b>.</div>
            <button disabled={!d.gmailOk} className={hot}>Send email</button>
          </form>
        )
      )}
    </div>
  );
}
