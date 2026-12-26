"use client";
import { useEffect, useState } from "react";
import CompanyBox from "@/components/CompanyBox";
import { useRouter } from "next/navigation";

interface Enq { id: number; no: string; d: string | null; stage: string; subject: string | null; typ: string; company: string; quotes: number }
interface Guess { path: string; name: string; company: string; quoteNo: string; date: string; total: number | null; work: "new_roll" | "job_work" | ""; textLen: number }
interface Used { id: number; enquiry_id: number; quote_no: string; company: string; d: string | null }
const SOURCES = ["Email", "Verbal (told to sales manager)", "WhatsApp", "Phone call", "Visit / walk-in", "Reference", "Exhibition", "Website", "IndiaMART", "Other"];
const box = "w-full rounded-md border border-stone-300 bg-white px-2 py-1.5 text-[13px]";
const lab = "mb-0.5 block text-[11px] font-semibold uppercase tracking-wide text-stone-600";

export default function UploadQuote({ managers, presetEnquiry, initialFile }: { managers: { id: number; name: string }[]; presetEnquiry: number | null; initialFile?: File }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [g, setG] = useState<Guess | null>(null);
  const [company, setCompany] = useState("");
  const [enqs, setEnqs] = useState<Enq[]>([]);
  const [enqId, setEnqId] = useState<string>(presetEnquiry ? String(presetEnquiry) : "new");
  const [no, setNo] = useState(""); const [date, setDate] = useState(""); const [total, setTotal] = useState("");
  const [work, setWork] = useState<"new_roll" | "job_work">("new_roll"); const [mgr, setMgr] = useState(""); const [note, setNote] = useState("");
  const [why, setWhy] = useState("");
  const [alreadySent, setAlreadySent] = useState(false);
  const [eDate, setEDate] = useState(""); const [src, setSrc] = useState(""); const [msg, setMsg] = useState("");
  const [used, setUsed] = useState<Used | null>(null); const [anyway, setAnyway] = useState(false);

  const post = async (body: unknown) => { const r = await fetch("/api/quote-upload", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { ok: r.ok, j: (await r.json().catch(() => ({}))) as Record<string, unknown> }; };
  const find = async (name: string) => { const r = await post({ action: "find", company: name }); setEnqs(((r.j.enquiries as Enq[]) ?? [])); };
  const [hint, setHint] = useState<{ tone: "warn" | "ok"; text: string } | null>(null);
  const check = async (n: string, eid?: string) => { setAnyway(false); if (!n.trim()) { setUsed(null); setHint(null); return; } const e = eid ?? enqId; const r = await post({ action: "check", quoteNo: n, enquiryId: e && e !== "new" ? +e : null }); setUsed((r.j.used as Used | null) ?? null); setHint((r.j.hint as { tone: "warn" | "ok"; text: string } | null) ?? null); };

  const sameEnq = !!used && enqId !== "new" && used.enquiry_id === +enqId;   // the number of a quotation already on the chosen enquiry: this is its revised version
  const upload = async (f: File) => {
    setBusy(true); setErr("");
    const fd = new FormData(); fd.append("file", f);
    const r = await fetch("/api/quote-upload", { method: "POST", body: fd });
    const j = (await r.json().catch(() => ({}))) as { error?: string; guess?: Guess; enquiries?: Enq[] };
    setBusy(false);
    if (!r.ok || !j.guess) { setErr(j.error ?? "Could not read the file."); return; }
    const x = j.guess; setG(x); setCompany(x.company); setNo(x.quoteNo); setDate(x.date); setEDate(x.date); setTotal(x.total ? String(Math.round(x.total)) : ""); setWork(x.work || "new_roll");
    setEnqs(j.enquiries ?? []);
    const pickedEnq = presetEnquiry ? String(presetEnquiry) : j.enquiries && j.enquiries.length === 1 ? String(j.enquiries[0].id) : "new";
    if (!presetEnquiry) setEnqId(pickedEnq);
    check(x.quoteNo, pickedEnq);
  };
  useEffect(() => { if (initialFile) void upload(initialFile); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const save = async () => {
    if (!g) return;
    setBusy(true); setErr("");
    const r = await post({ action: "save", path: g.path, name: g.name, company, enquiryId: enqId === "new" ? null : +enqId, quoteNo: no, date, total: total ? +total : null, work, managerId: mgr ? +mgr : null, note,
      enquiryDate: eDate, source: src, message: msg, allowDuplicate: anyway, alreadySent, revisionReason: sameEnq ? why : "" });
    setBusy(false);
    if (!r.ok) { setErr(String(r.j.error ?? "Could not record it.")); return; }
    router.push(r.j.quoteId ? `/quotes/${r.j.quoteId}` : `/enquiries/${r.j.enquiryId}`);
  };
  const isNew = enqId === "new";

  return (
    <div className="max-w-3xl space-y-3">
      {!g ? (
        <div className="rounded-lg border border-stone-300 bg-white p-4">
          {initialFile ? null : <div className="mb-2 text-[14px] font-semibold">1. Choose the quotation file (PDF)</div>}
          {initialFile ? null : <input type="file" accept=".pdf,.docx,.xlsx,image/*" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }} className={box} />}
          {initialFile && err ? <button type="button" onClick={() => upload(initialFile)} className="mt-2 rounded-md border border-stone-400 px-3 py-1 text-[12px] font-semibold">Try again</button> : null}
          <div className="mt-2 text-[12px] text-stone-600">{busy ? "Reading the quotation…" : "The quotation number, date, total and company are read from the file; you check them in the next step."}</div>
        </div>
      ) : (
        <div className="rounded-lg border border-stone-300 bg-white p-4">
          <div className="mb-1 text-[14px] font-semibold">2. Check and record: {g.name}</div>
          {g.textLen < 40 ? <div className="mb-2 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[12px] text-amber-900">The text of this file could not be read (a scanned picture?). Type the details below.</div> : null}

          <div className="mb-1 text-[12px] font-bold uppercase tracking-wide text-stone-700">The quotation</div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div className={presetEnquiry ? "hidden" : ""}><label className={lab}>Company</label>
              <CompanyBox className={box} value={company} onChange={setCompany} onDone={() => { if (company.trim().length >= 2) void find(company); }} placeholder="Company the quotation went to" /></div>
            <div className={presetEnquiry ? "hidden" : ""}><label className={lab}>Enquiry</label>
              <select className={box} value={enqId} onChange={(e) => { setEnqId(e.target.value); void check(no, e.target.value); }}>
                <option value="new">New enquiry: record it together with this quotation</option>
                {presetEnquiry && !enqs.some((x) => x.id === presetEnquiry) ? <option value={presetEnquiry}>This enquiry</option> : null}
                {enqs.map((x) => <option key={x.id} value={x.id}>{x.company}{x.d ? ` · ${x.d}` : ""}{x.subject ? ` · ${x.subject.slice(0, 40)}` : ""}{x.quotes ? ` · ${x.quotes} quotation(s) already` : ""}</option>)}
              </select></div>
            <div><label className={lab}>Quotation number (as on the file)</label>
              <input className={box} value={no} onChange={(e) => setNo(e.target.value)} onBlur={() => check(no)} placeholder="e.g. ARLLP/SSPMPL/2026-27/M110" /></div>
            <div><label className={lab}>Quotation date</label><input type="date" className={box} value={date} onChange={(e) => setDate(e.target.value)} /></div>
            <div><label className={lab}>Total before GST (Rs)</label><input className={box} inputMode="numeric" value={total} onChange={(e) => setTotal(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="leave empty if unknown" /></div>
            <div><label className={lab}>Type of work</label>
              <select className={box} value={work} onChange={(e) => setWork(e.target.value as "new_roll" | "job_work")}><option value="new_roll">New roller</option><option value="job_work">Job work</option></select></div>
          </div>

          {used && sameEnq ? (
            <div className="mt-2 rounded-md border border-emerald-400 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-950">
              <b>This is a revised version</b> of {used.quote_no}: it is saved as its next revision.
              <label className="mt-2 block"><span className="text-[13.5px] font-bold">What are we changing in this revision?</span>
                <textarea rows={2} value={why} onChange={(e) => setWhy(e.target.value)} placeholder="e.g. bearing changed to 22315K, rate revised" className={box + " mt-1"} /></label>
            </div>
          ) : null}
          {hint ? <div className={`mt-2 rounded-md border px-3 py-2 text-[13px] ${hint.tone === "warn" ? "border-amber-400 bg-amber-50 text-amber-950" : "border-emerald-300 bg-emerald-50 text-emerald-950"}`}>{hint.text}</div> : null}
          {used && !sameEnq ? (
            <div className="mt-2 rounded-md border border-amber-400 bg-amber-50 px-3 py-2 text-[13px] text-amber-950">
              <b>This number is already used</b> by {used.company} (quotation {used.quote_no}{used.d ? `, ${used.d}` : ""}, <a className="underline" href={`/enquiries/${used.enquiry_id}`} target="_blank" rel="noreferrer">enquiry {used.enquiry_id}</a>).
              The sales manager made this one outside the app, so he may have used a number the app already has.
              <label className="mt-1 flex items-center gap-2 font-semibold"><input type="checkbox" checked={anyway} onChange={(e) => setAnyway(e.target.checked)} />Record anyway: keep his number, marked “{no.trim()} (outside app)”</label>
            </div>
          ) : null}

          <div className="mb-1 mt-4 text-[12px] font-bold uppercase tracking-wide text-stone-700">{isNew ? "The enquiry (a new one is recorded)" : "Other details"}</div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div><label className={lab}>Sales manager</label>
              <select className={box} value={mgr} onChange={(e) => setMgr(e.target.value)}><option value="">Not set</option>{managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></div>
            {isNew ? (
              <>
                <div><label className={lab}>Enquiry date</label><input type="date" className={box} value={eDate} onChange={(e) => setEDate(e.target.value)} /></div>
                <div><label className={lab}>Lead source</label>
                  <select className={box} value={src} onChange={(e) => setSrc(e.target.value)}><option value="">Not known (quotation only)</option>{SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}</select></div>
                <div className="md:col-span-2"><label className={lab}>Client’s message / enquiry (optional: paste it if you have it)</label>
                  <textarea className={box + " h-24"} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Leave empty if there was no written enquiry: it is then marked “no enquiry received, made on the basis of the quotation”." /></div>
              </>
            ) : null}
            <div className="md:col-span-2"><label className={lab}>Note (optional)</label><input className={box} value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. made by Ashish on his own sheet" /></div>
          </div>

          <div className="mt-2 text-[12px] text-stone-600">It is saved as a quotation made <b>outside the app</b>, with this file as its PDF. It opens like any other quotation, where you can send it to the MD, to the sales manager and to the client{isNew ? ", and the enquiry is recorded with it" : ""}.</div>
          <div className="mt-3 flex flex-wrap gap-2">
            <label className="mb-3 flex items-center gap-2 text-[13px] font-medium text-stone-900"><input type="checkbox" checked={alreadySent} onChange={(e) => setAlreadySent(e.target.checked)} />The client already has this quotation (record it as sent)</label>
            <button onClick={save} disabled={busy || (!!used && !anyway && !sameEnq)} title={used && !anyway ? "This number is already used: tick “Record anyway” or change it" : ""}
              className="rounded-md bg-stone-900 px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : isNew ? "Save enquiry + quotation" : "Save quotation"}</button>
            <button onClick={() => { setG(null); setErr(""); setUsed(null); }} disabled={busy} className="rounded-md border border-stone-300 px-3 py-2 text-[13px]">Choose another file</button>
          </div>
        </div>
      )}
      {err ? <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-[13px] font-semibold text-red-800">{err}</div> : null}
    </div>
  );
}
