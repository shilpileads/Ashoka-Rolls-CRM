"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

const box = "w-full rounded-md border border-stone-400 bg-white px-2 py-1 text-[13px] text-stone-950";

/** Inside the "email to the client" form: the person is not in the contact list, so add them right here (saved on the company) and they go straight into the To box. */
export default function MailContactAdd({ clientId }: { clientId: number }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", designation: "", phone: "", email: "" });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  const save = async () => {
    if (!f.email.trim() || !f.email.includes("@")) { setMsg("An email address is needed to send to them."); return; }
    setBusy(true); setMsg("");
    try {
      const j = await (await fetch("/api/client/contacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ clientId, save: { contacts: [f] } }) })).json();
      if (j.error) { setMsg(j.error); return; }
      window.dispatchEvent(new CustomEvent("mail-add-to", { detail: { email: f.email.trim() } }));
      setMsg(`${f.name || f.email} saved on this company and added to To.`);
      setF({ name: "", designation: "", phone: "", email: "" }); setOpen(false);
      router.refresh();
    } finally { setBusy(false); }
  };

  return (
    <div className="text-stone-950">
      <button type="button" onClick={() => setOpen(!open)} className="text-[13px] font-semibold underline hover:text-red-700">{open ? "Close" : "+ Contact not in the list? Add them here"}</button>
      {msg && <span className="ml-3 text-[13px] font-semibold">{msg}</span>}
      {open && (
        <div className="mt-2 grid gap-2 rounded-lg border border-stone-300 bg-stone-50 p-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-[11px] font-medium">Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={box} /></label>
          <label className="text-[11px] font-medium">Designation<input value={f.designation} onChange={(e) => setF({ ...f, designation: e.target.value })} className={box} /></label>
          <label className="text-[11px] font-medium">Phone<input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} className={box} /></label>
          <label className="text-[11px] font-medium">Email<input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} className={box} /></label>
          <div className="sm:col-span-2 lg:col-span-4"><button type="button" disabled={busy} onClick={() => void save()} className="rounded-md bg-stone-900 px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-stone-700 disabled:opacity-50">{busy ? "Saving…" : "Save contact and add to To"}</button></div>
        </div>
      )}
    </div>
  );
}
