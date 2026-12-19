"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

interface C { name: string | null; designation: string | null; phone: string | null; phone2: string | null; email: string | null; email2: string | null; on: boolean }
interface Found { contacts: (Omit<C, "on"> & { extra?: boolean })[]; address: string | null; city: string | null; state: string | null; gst_no: string | null }

const box = "w-full rounded border border-stone-400 bg-white px-1.5 py-0.5 text-[12.5px] text-stone-950";

/** Upload a photo or file (visiting card, letterhead, signature, PO): it is read, you check what it found, and the people are saved on THIS company. A person can have two emails and two phones. */
export default function ContactUpload({ clientId }: { clientId: number }) {
  const router = useRouter();
  const pick = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState("");
  const [rows, setRows] = useState<C[] | null>(null);
  const [addr, setAddr] = useState({ address: "", city: "", state: "", gst_no: "", on: false });

  const read = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy("Reading…"); setMsg(""); setRows(null);
    try {
      const fd = new FormData();
      for (const f of Array.from(list).slice(0, 4)) fd.append("files", f);
      const up = await (await fetch("/api/draft/upload", { method: "POST", body: fd })).json();
      if (!up.files?.length) { setMsg(up.error ?? "Could not upload."); return; }
      const j = (await (await fetch("/api/client/contacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ clientId, files: up.files }) })).json()) as Found & { error?: string };
      if (j.error) { setMsg(j.error); return; }
      setRows(j.contacts.map((c) => ({ name: c.name, designation: c.designation, phone: c.phone, phone2: c.phone2 ?? null, email: c.email, email2: c.email2 ?? null, on: !c.extra })));
      setAddr({ address: j.address ?? "", city: j.city ?? "", state: j.state ?? "", gst_no: j.gst_no ?? "", on: !!(j.address || j.city || j.gst_no) });
      if (!j.contacts.length && !j.address && !j.gst_no) setMsg("I could not find any person or address in that. Try a clearer photo.");
    } catch { setMsg("Could not read that file."); } finally { setBusy(""); if (pick.current) pick.current.value = ""; }
  };
  const set = (i: number, k: keyof C, v: string) => setRows((p) => p && p.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const save = async () => {
    setBusy("Saving…");
    try {
      const contacts = (rows ?? []).filter((r) => r.on).map((r) => ({ name: r.name, designation: r.designation, phone: r.phone, phone2: r.phone2, email: r.email, email2: r.email2 }));
      const body = { clientId, save: { contacts, ...(addr.on ? { address: addr.address, city: addr.city, state: addr.state, gst_no: addr.gst_no } : {}) } };
      const j = await (await fetch("/api/client/contacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
      if (j.error) { setMsg(j.error); return; }
      setMsg(`Saved: ${j.added} new${j.updated ? `, ${j.updated} already there (filled in the missing details)` : ""}.`); setRows(null); router.refresh();
    } finally { setBusy(""); }
  };

  return (
    <div className="mt-2 rounded-lg border border-stone-300 bg-white p-2.5 text-stone-950">
      <input ref={pick} type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.gif" className="hidden" onChange={(e) => void read(e.target.files)} />
      <button type="button" disabled={!!busy} onClick={() => pick.current?.click()} className="rounded-md border border-stone-500 bg-white px-3 py-1.5 text-[12.5px] font-semibold hover:border-red-600 hover:text-red-700 disabled:opacity-50">📎 Upload a photo or file: contacts are read and saved</button>
      <span className="ml-2 text-[12px]">visiting card, letterhead, mail signature, PO</span>
      {busy && <div className="mt-1.5 text-[12.5px] font-semibold">{busy}</div>}
      {msg && <div className="mt-1.5 text-[12.5px] font-semibold">{msg}</div>}
      {rows && rows.length > 0 && (
        <div className="mt-2 space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wide">Found: check, change if needed, then save</div>
          {rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[auto_1fr_1fr] items-center gap-1.5 rounded-md border border-stone-300 p-1.5">
              <input type="checkbox" checked={r.on} onChange={(e) => setRows((p) => p && p.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} />
              <input value={r.name ?? ""} onChange={(e) => set(i, "name", e.target.value)} placeholder="Name" className={box} />
              <input value={r.designation ?? ""} onChange={(e) => set(i, "designation", e.target.value)} placeholder="Job title" className={box} />
              <span />
              <input value={r.phone ?? ""} onChange={(e) => set(i, "phone", e.target.value)} placeholder="Phone 1" className={box} />
              <input value={r.phone2 ?? ""} onChange={(e) => set(i, "phone2", e.target.value)} placeholder="Phone 2" className={box} />
              <span />
              <input value={r.email ?? ""} onChange={(e) => set(i, "email", e.target.value)} placeholder="Email 1" className={box} />
              <input value={r.email2 ?? ""} onChange={(e) => set(i, "email2", e.target.value)} placeholder="Email 2" className={box} />
            </div>
          ))}
        </div>
      )}
      {rows && (addr.address || addr.city || addr.gst_no) && (
        <div className="mt-2 grid grid-cols-[auto_2fr_1fr_1fr_1fr] items-center gap-1.5">
          <input type="checkbox" checked={addr.on} onChange={(e) => setAddr({ ...addr, on: e.target.checked })} />
          <input value={addr.address} onChange={(e) => setAddr({ ...addr, address: e.target.value })} placeholder="Address" className={box} />
          <input value={addr.city} onChange={(e) => setAddr({ ...addr, city: e.target.value })} placeholder="City" className={box} />
          <input value={addr.state} onChange={(e) => setAddr({ ...addr, state: e.target.value })} placeholder="State" className={box} />
          <input value={addr.gst_no} onChange={(e) => setAddr({ ...addr, gst_no: e.target.value })} placeholder="GST no." className={box} />
        </div>
      )}
      {rows && (rows.length > 0 || addr.on) && <button type="button" disabled={!!busy} onClick={() => void save()} className="mt-2 rounded-md bg-red-600 px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-red-700 disabled:opacity-50">Save on this company</button>}
    </div>
  );
}
