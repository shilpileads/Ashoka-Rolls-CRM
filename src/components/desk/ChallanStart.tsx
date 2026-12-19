"use client";
import { useEffect, useRef, useState } from "react";
import CompanyBox from "@/components/CompanyBox";
import { JOB_WORKS } from "@/lib/workTypes";
import { useArrowPick } from "@/components/useArrowPick";
import { useRouter } from "next/navigation";
import Link from "next/link";
import LinkedDocs from "@/components/LinkedDocs";
import NextSteps from "@/components/desk/NextSteps";
import type { Linked } from "@/lib/linkedTypes";
import type { ChallanGuess, ChallanLine, ChallanMatch, ChallanMatchResult, ChallanPerson, ChallanSaved } from "@/lib/challanTypes";

// the same look as the PO upload page
const input = "w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 text-[14px] focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500";
const lab = "mb-1 block text-[12px] font-semibold text-stone-700";
const dashed = "rounded-md border border-dashed border-stone-400 px-3 py-1 text-[12.5px] font-semibold text-stone-700 hover:border-red-400 hover:text-red-700";
const red = "rounded-lg bg-red-600 px-6 py-2.5 text-[14px] font-semibold text-white hover:bg-red-700 disabled:opacity-50";
const plain = "rounded-lg border border-stone-300 bg-white px-4 py-2 text-[14px] font-semibold hover:border-red-400";
const SOURCES = ["Verbal (told to sales manager)", "Phone call", "WhatsApp", "Visit", "Email"];
const blankLine = (): ChallanLine => ({ roller: "", work: "", qty: 1, dia: null, finishDia: null, fl: null, camber: "", hardness: "", rubber: "", jobNo: "", remark: "", thickness: "", journalRepair: "" });
const blank = (company: string): ChallanGuess => ({
  path: "", name: "", company, address: "", city: "", state: "", gstNo: "", challanNo: "", date: "", receivedOn: "", unit: "Ghaziabad", poRef: "", remarks: "",
  lines: [blankLine()], people: [], jobCardNo: "", vehicleNo: "", transporter: "", ewayNo: "", returnBy: "", value: null, extra: [], warnings: [], readByAi: false, dup: null,
});
const fileUrl = (p: string) => `/api/file?p=${encodeURIComponent(p)}`;
const numIn = (v: string) => { const x = parseFloat(v); return Number.isFinite(x) ? x : null; };
const key = (s: string) => s.toLowerCase().replace(/^\s*m\/s\.?/, "").replace(/\b(pvt|private|ltd|limited|llp|the)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim().split(" ").slice(0, 2).join(" ");
const words = (s: string) => s.toLowerCase().replace(/\b(rolls?|rollers?|new|the|of|for)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter(Boolean);
const sameRoll = (a: string, b: string) => { const x = words(a), y = words(b); const [s, l] = x.length <= y.length ? [x, y] : [y, x]; return s.length > 0 && s.every((w) => l.includes(w)); };
/** What the file says wins; a box it leaves empty keeps what was typed or came from the enquiry. */
function merge(read: ChallanGuess, typed: ChallanGuess): ChallanGuess {
  const out = { ...read } as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(typed)) if (out[k] === "" || out[k] === null) out[k] = v;
  const g = out as unknown as ChallanGuess;
  g.lines = read.lines.length ? read.lines.map((l) => {
    const known = typed.lines.find((t) => t.roller && sameRoll(t.roller, l.roller));
    if (!known) return l;
    const filled = { ...l, dia: l.dia ?? known.dia, fl: l.fl ?? known.fl, work: l.work || known.work, rubber: l.rubber || known.rubber };
    if ((l.dia == null && known.dia != null) || (l.fl == null && known.fl != null)) filled.remark = [l.remark, "Size taken from the enquiry"].filter(Boolean).join(" · ");
    return filled;
  }) : typed.lines;
  g.people = [...read.people, ...typed.people.filter((p) => (p.name || p.email) && !read.people.some((q) => (p.email && q.email === p.email) || (!p.email && q.name === p.name)))];
  g.extra = [...read.extra, ...typed.extra.filter((x) => x.label && !read.extra.some((y) => y.label === x.label))];
  return g;
}

interface Target { enquiryId: number; company: string; label: string }
interface Hit { id: number; company: string; d: string | null; subject: string | null }
function Fld({ label, children, wide }: { label: string; children: React.ReactNode; wide?: string }) {
  return <div className={wide}><label className={lab}>{label}</label>{children}</div>;
}
const orders = (m: ChallanMatch) => [m.quotes.length ? `Quotation ${m.quotes[0]}` : "Quotation NA", m.pis.length ? `PI ${m.pis[0].label}` : "PI NA", m.pos.length ? `PO ${m.pos[0].label}` : "PO NA", m.challans.length ? `Already has challan ${m.challans.join(", ")}` : ""].filter(Boolean).join(" · ");

/** Upload a challan: the file fills every box. Opened from an enquiry it is saved there; opened from anywhere else the app finds the enquiry and you confirm. */
export default function ChallanStart({ managers, enquiry, back, prefill, linked, existing }: { linked?: Linked | null; existing?: number | null; managers: { id: number; name: string }[]; enquiry: Target | null; back: string; prefill?: Omit<Partial<ChallanGuess>, "lines"> & { lines?: Partial<ChallanLine>[] } }) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null), [over, setOver] = useState(false), [thumb, setThumb] = useState("");
  const [busy, setBusy] = useState(false), [reading, setReading] = useState(false), [err, setErr] = useState("");
  // opened from an enquiry: what the app already knows is filled in before any file is chosen
  const [g, setG] = useState<ChallanGuess>(() => { const b = blank(enquiry?.company ?? ""); return { ...b, ...prefill, lines: prefill?.lines?.length ? prefill.lines.map((l) => ({ ...blankLine(), ...l })) : b.lines }; });
  const [match, setMatch] = useState<ChallanMatchResult | null>(null);
  const [pick, setPick] = useState<Target | "new" | null>(enquiry);
  const [choosing, setChoosing] = useState(false), [q, setQ] = useState(""), [hits, setHits] = useState<Hit[]>([]);
  const [mgr, setMgr] = useState(""), [src, setSrc] = useState(SOURCES[0]), [again, setAgain] = useState(false);
  const [done, setDone] = useState<ChallanSaved | null>(null);
  // the papers of the enquiry in hand; when one is picked on this page, its details fill the empty boxes
  const [links, setLinks] = useState<Linked | null>(linked ?? null);
  const picked_ = pick && pick !== "new" ? pick.enquiryId : null;
  useEffect(() => {
    if (enquiry || existing) return;
    if (!picked_) { setLinks(null); return; }
    let alive = true;
    void fetch(`/api/challan-upload?enquiry=${picked_}`).then((r) => r.json()).then((j) => {
      if (!alive || !j.linked) return;
      setLinks(j.linked as Linked);
      const p = j.prefill as Partial<ChallanGuess> & { lines?: Partial<ChallanLine>[] };
      setG((x) => {
        const next = { ...x } as unknown as Record<string, unknown>;
        for (const k of ["company", "address", "city", "state", "gstNo", "poRef"] as const) if (!x[k] && p[k]) next[k] = p[k];
        const g2 = next as unknown as ChallanGuess;
        if (p.lines?.length && !x.lines.some((l) => l.roller.trim())) g2.lines = p.lines.map((l) => ({ ...blankLine(), ...l }));
        return g2;
      });
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [picked_]);
  // opened from a company: look for its enquiry straight away
  useEffect(() => { if (!enquiry && !existing && prefill?.company) void lookUp(); }, []);
  const set = (patch: Partial<ChallanGuess>) => setG((x) => ({ ...x, ...patch }));
  const setL = (k: number, patch: Partial<ChallanLine>) => setG((x) => ({ ...x, lines: x.lines.map((l, i) => (i === k ? { ...l, ...patch } : l)) }));
  const setP = (k: number, patch: Partial<ChallanPerson>) => setG((x) => ({ ...x, people: x.people.map((p, i) => (i === k ? { ...p, ...patch } : p)) }));
  const setC = (k: number, patch: Partial<{ label: string; value: string }>) => setG((x) => ({ ...x, extra: x.extra.map((p, i) => (i === k ? { ...p, ...patch } : p)) }));
  const post = async (body: Record<string, unknown>) => (await fetch("/api/challan-upload", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  const take = (m: ChallanMatch) => { setPick({ enquiryId: m.enquiryId, company: m.company, label: m.label }); setChoosing(false); };
  const suggest = (mr: ChallanMatchResult) => { if (enquiry) return; setMatch(mr); const best = mr.matches.find((m) => m.enquiryId === mr.suggest.enquiryId); if (best) take(best); else { setPick("new"); setChoosing(false); } };

  const choose = async (f: File | null) => {
    setFile(f); setErr(""); setAgain(false); setThumb(f && /^image\//.test(f.type) ? URL.createObjectURL(f) : "");
    if (!f) return;
    setReading(true);
    try {
      const fd = new FormData(); fd.append("file", f); if (enquiry) fd.append("enquiry", String(enquiry.enquiryId));
      const j = await (await fetch("/api/challan-upload", { method: "POST", body: fd })).json();
      if (j.error) throw new Error(j.error);
      const read = j.guess as ChallanGuess;
      if (existing) setG((typed) => ({ ...merge(typed, read), lines: typed.lines, path: read.path, name: read.name, warnings: read.warnings, people: read.people, dup: null }));
      else { setG((typed) => { const m = merge(read, typed); if (!m.lines.length) m.lines = [blankLine()]; return m; }); suggest(j.match as ChallanMatchResult); }
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not read the file. Type the details."); }
    setReading(false);
  };
  /** Typed without a file: look for the enquiry once the company is filled in. */
  const lookUp = async () => {
    if (enquiry || file || g.company.trim().length < 3) return;
    const j = await post({ ...g, action: "match" });
    if (!j.error) { set({ dup: j.dup ?? null }); suggest(j.match as ChallanMatchResult); }
  };
  const search = async (v: string) => {
    setQ(v); if (v.trim().length < 2) { setHits([]); return; }
    const j = await (await fetch(`/api/enquiry-search?q=${encodeURIComponent(v.trim())}`)).json(); setHits(j.rows ?? []);
  };
  const nav = useArrowPick(hits.length, (i) => { const h = hits[i]; setPick({ enquiryId: h.id, company: h.company, label: h.subject ?? "" }); setChoosing(false); setQ(""); setHits([]); }, q);
  const save = async (attachTo?: number) => {
    if (!attachTo && !pick) { setErr("Say what this challan is for: pick one at the top."); setChoosing(true); return; }
    setErr(""); setBusy(true);
    try {
      const j = await post({ ...g, enquiryId: pick && pick !== "new" ? pick.enquiryId : null, managerId: mgr ? +mgr : null, source: src, allowDuplicate: again, ...(attachTo ? { action: "attach", jobcardId: attachTo } : {}) });
      if (j.dup) set({ dup: j.dup });
      if (j.error) throw new Error(j.error);
      setDone(j as ChallanSaved); window.scrollTo({ top: 0 }); router.refresh();
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not save."); }
    setBusy(false);
  };

  if (done) return (
    <div className="mx-auto max-w-5xl rounded-2xl border border-emerald-300 bg-emerald-50 p-5 text-emerald-950">
      <div className="text-[17px] font-semibold">{done.attached ? `Challan ${g.challanNo}: the copy is attached. Rollers were not added again.` : `Challan ${g.challanNo} saved.${done.jobNo ? ` Job card ${done.jobNo}.` : ""}`}</div>
      {done.contacts.length ? <div className="mt-1 text-[14px]">Contacts saved: {done.contacts.map((c) => c.name || c.email).join(", ")}</div> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        {g.path ? <a href={fileUrl(g.path) + "&dl=1"} className={plain}>Download challan copy</a> : null}
        <Link href={`/jobwork/${done.clientId}?show=all&open=${done.jobcardId}`} className={plain}>Job card</Link>
        <Link href={`/desk/challan?company=${done.clientId}`} className={plain}>Challans</Link>
      </div>
      {done.enquiryId ? (() => { const pk = pick && pick !== "new" ? match?.matches.find((m) => m.enquiryId === pick.enquiryId) : undefined; return <NextSteps enquiryId={done.enquiryId} created={done.created} challan={g.challanNo} quotation={pk?.quotes[0] ?? null} pi={pk?.pis[0]?.label ?? null} piId={done.piId} po={pk?.pos[0]?.label ?? null} />; })() : null}
    </div>
  );

  const picked = pick && pick !== "new" ? match?.matches.find((m) => m.enquiryId === pick.enquiryId) : undefined;
  const otherName = enquiry && file && g.company.trim() && key(g.company) !== key(enquiry.company);
  const text = (k: "challanNo" | "jobCardNo" | "company" | "poRef" | "vehicleNo" | "transporter" | "ewayNo" | "city" | "state") => <input value={g[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<ChallanGuess>)} onBlur={k === "company" ? () => void lookUp() : undefined} className={input} />;
  const date = (k: "date" | "receivedOn" | "returnBy") => <input type="date" value={g[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<ChallanGuess>)} className={input} />;
  const roll = (k: number, f: "roller" | "rubber" | "hardness" | "thickness" | "camber" | "jobNo" | "journalRepair" | "remark") => <input value={g.lines[k][f]} onChange={(e) => setL(k, { [f]: e.target.value } as Partial<ChallanLine>)} className={input} />;
  const size = (k: number, f: "dia" | "finishDia" | "fl") => <input type="number" step="any" inputMode="decimal" aria-label={f === "dia" ? "Diameter" : f === "fl" ? "Face length" : "Finish diameter"} value={g.lines[k][f] ?? ""} onChange={(e) => setL(k, { [f]: numIn(e.target.value) } as Partial<ChallanLine>)} className={input} />;

  return (
    <div className="mx-auto max-w-5xl space-y-9">
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const x = e.dataTransfer.files?.[0]; if (x) void choose(x); }}
        onClick={() => ref.current?.click()}
        className={`flex min-h-[10rem] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition ${over ? "border-red-500 bg-red-50" : file ? "border-emerald-500 bg-emerald-50" : "border-stone-300 bg-white hover:border-red-400"}`}>
        <input ref={ref} type="file" accept=".pdf,.png,.jpg,.jpeg,.webp" className="hidden" onChange={(e) => void choose(e.target.files?.[0] ?? null)} />
        {file ? (
          <>
            {thumb ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={thumb} alt="" className="mb-2 max-h-32 rounded-md border border-stone-300" /> : null}
            <div className="text-[15px] font-semibold text-emerald-900">{file.name}</div>
            <div className="text-[12.5px] text-stone-600">click to choose a different file</div>
          </>
        ) : (
          <>
            <div className="text-[17px] font-semibold text-stone-900">Choose the challan file</div>
            <div className="mt-1 text-[13px] text-stone-600">or drop it here (photo or PDF)</div>
          </>
        )}
      </div>

      {g.path && !reading ? (
        <div className="!mt-3 flex flex-wrap justify-center gap-3">
          <a href={fileUrl(g.path) + "&dl=1"} className={plain}>Download challan copy</a>
          <a href={fileUrl(g.path)} target="_blank" rel="noreferrer" className={plain}>View it</a>
        </div>
      ) : null}

      {reading ? <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-[14px] text-sky-950">Reading the challan...</div> : null}
      {g.warnings.length ? <div className="rounded-xl border border-amber-400 bg-amber-50 px-4 py-3 text-[14px] text-amber-950"><ul className="ml-4 list-disc">{g.warnings.map((w) => <li key={w}>{w}</li>)}</ul></div> : null}
      {otherName ? <div className="rounded-xl border border-amber-400 bg-amber-50 px-4 py-3 text-[14px] text-amber-950">This challan looks like it is from <b>{g.company}</b>, not {enquiry!.company}. Check before you save.</div> : null}
      {g.dup && !existing ? <div className="rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-[14px] text-red-900">Challan <b>{g.challanNo}</b> is already in the app.
        <div className="mt-2 flex flex-wrap items-center gap-4">
          <button type="button" className={red} disabled={busy || !g.path} onClick={() => save(g.dup!.jobcardId)}>Attach this file to it</button>
          <label className="flex items-center gap-2"><input type="checkbox" checked={again} onChange={(e) => setAgain(e.target.checked)} /> It is a different challan</label>
        </div></div> : null}

      {/* only when the enquiry is not already known */}
      {links ? <LinkedDocs l={links} className="!mt-4" /> : null}

      {!enquiry && !existing && !reading ? (
        <div className="rounded-2xl border border-stone-300 bg-white p-4">
          <div className="text-[12px] font-bold uppercase tracking-wide text-stone-600">This challan is for</div>
          {pick ? (
            <div className="mt-1 flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                {pick === "new" ? <><div className="text-[16px] font-semibold text-stone-900">A new transaction</div><div className="mt-1 text-[13px] text-stone-700">Nothing in the app matches this challan: no enquiry, quotation, PO or PI. Saving makes the enquiry from it automatically; the PI, PO or quotation can be added to it straight after.</div></> : <>
                  <div className="text-[16px] font-semibold text-stone-900">{pick.company}</div>
                  <div className="text-[13px] text-stone-700">{pick.label}</div>
                  {picked && orders(picked) ? <div className="mt-1 text-[13px] text-stone-800">{orders(picked)}</div> : null}
                  {picked?.good && picked.why ? <div className="mt-1 text-[12.5px] text-emerald-900">Matched: {picked.why}</div> : null}
                </>}
              </div>
              <button type="button" onClick={() => setChoosing((v) => !v)} className="rounded-md border border-stone-300 px-3 py-1.5 text-[13px] font-semibold hover:border-red-400">Change</button>
            </div>
          ) : <div className="mt-1 text-[14px] text-stone-700">Choose the file and it is found, or search below.</div>}
          {choosing || !pick ? (
            <div className="mt-3 space-y-2 border-t border-stone-200 pt-3">
              {match?.matches.map((m) => (
                <button type="button" key={m.enquiryId} onClick={() => take(m)} className="block w-full rounded-lg border border-stone-300 px-3 py-2 text-left text-[13.5px] hover:border-red-400">
                  <b>{m.company}</b> · {m.label}{orders(m) ? <div className="text-[12px] text-stone-600">{orders(m)}</div> : null}
                </button>
              ))}
              <input value={q} onChange={(e) => void search(e.target.value)} onKeyDown={nav.onKeyDown} placeholder="Search a company..." className={input} />
              {hits.map((h, i) => <button type="button" key={h.id} onClick={() => { setPick({ enquiryId: h.id, company: h.company, label: h.subject ?? "" }); setChoosing(false); setQ(""); setHits([]); }} data-pick={i === nav.sel ? "on" : undefined} onMouseEnter={() => nav.setSel(i)} className={`${i === nav.sel ? "border-red-500 bg-red-50" : "border-stone-200"} block w-full rounded-lg border px-3 py-1.5 text-left text-[13px] hover:border-red-400`}><b>{h.company}</b> <span className="text-stone-600">{h.d} · {h.subject}</span></button>)}
              <button type="button" onClick={() => { setPick("new"); setChoosing(false); }} className={dashed}>+ New enquiry</button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* the challan's details: three columns, the fields one below the other */}
      <div className="grid items-start gap-x-8 gap-y-6 px-4 md:grid-cols-3">
        <div className="space-y-6">
          <Fld label="Challan / RGP number">{text("challanNo")}</Fld>
          <Fld label="Challan date">{date("date")}</Fld>
          <Fld label="Rollers received on">{date("receivedOn")}</Fld>
          <Fld label="Job card no. (ours)">{text("jobCardNo")}</Fld>
          <Fld label="Client PO / job order no.">{text("poRef")}</Fld>
          <Fld label="Our unit"><select value={g.unit} onChange={(e) => set({ unit: e.target.value as ChallanGuess["unit"] })} className={input}><option>Ghaziabad</option><option>Ahmedabad</option></select></Fld>
        </div>
        <div className="space-y-6">
          <Fld label="Company"><CompanyBox value={g.company} onChange={(v) => set({ company: v })} onDone={() => void lookUp()} className={input} /></Fld>
          <Fld label="Client GST no."><input value={g.gstNo} onChange={(e) => set({ gstNo: e.target.value.toUpperCase() })} className={input} /></Fld>
          <Fld label="Address"><input value={g.address} onChange={(e) => set({ address: e.target.value })} className={input} /></Fld>
          <Fld label="City">{text("city")}</Fld>
          <Fld label="State">{text("state")}</Fld>
        </div>
        <div className="space-y-6">
          <Fld label="Value of material (Rs)"><input type="number" step="any" inputMode="decimal" value={g.value ?? ""} onChange={(e) => set({ value: numIn(e.target.value) })} className={input} /></Fld>
          <Fld label="To be returned by">{date("returnBy")}</Fld>
          <Fld label="Vehicle no.">{text("vehicleNo")}</Fld>
          <Fld label="Transporter">{text("transporter")}</Fld>
          <Fld label="E-way bill no.">{text("ewayNo")}</Fld>
        </div>
      </div>

      <div className="grid items-start gap-x-8 gap-y-6 px-4 md:grid-cols-3">
        {pick === "new" ? <>
          <Fld label="Sales manager"><select value={mgr} onChange={(e) => setMgr(e.target.value)} className={input}><option value="">Choose...</option>{managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Fld>
          <Fld label="How the order came"><select value={src} onChange={(e) => setSrc(e.target.value)} className={input}>{SOURCES.map((s) => <option key={s}>{s}</option>)}</select></Fld>
          <div className="hidden md:block" />
        </> : null}
        {g.extra.map((c, i) => (
          <div key={i}>
            <div className="mb-1 flex items-center gap-2">
              <input value={c.label} onChange={(e) => setC(i, { label: e.target.value })} placeholder="Field name" className="min-w-0 flex-1 border-b border-dashed border-stone-300 bg-transparent px-0.5 py-0.5 text-[12px] font-semibold text-stone-700 focus:border-red-500 focus:outline-none" />
              <button type="button" onClick={() => set({ extra: g.extra.filter((_, k) => k !== i) })} className="text-[12px] font-semibold text-red-700 underline">Remove</button>
            </div>
            <input value={c.value} onChange={(e) => setC(i, { value: e.target.value })} className={input} />
          </div>
        ))}
        <Fld label="Remarks" wide="md:col-span-3"><input value={g.remarks} onChange={(e) => set({ remarks: e.target.value })} className={input} /></Fld>
        <div><button type="button" onClick={() => set({ extra: [...g.extra, { label: "", value: "" }] })} className="rounded-md border border-dashed border-stone-400 px-4 py-2 text-[13px] font-semibold text-stone-700 hover:border-red-400 hover:text-red-700">+ Add a field</button></div>
      </div>

      <fieldset disabled={!!existing} className={existing ? "opacity-80" : ""}>
        <div className="mb-2 flex items-center gap-3">
          <span className="text-[15px] font-semibold text-stone-900">Rollers received</span>
          <button type="button" onClick={() => set({ lines: [...g.lines, blankLine()] })} className={`ml-auto ${dashed}`}>+ Add a roller</button>
        </div>
        <div className="space-y-3">
          {g.lines.map((l, i) => (
            <div key={i} className="rounded-xl border border-stone-300 bg-white p-4">
              <div className="grid items-start gap-x-8 gap-y-4 md:grid-cols-3">
                <div className="space-y-4">
                  <Fld label="Roller">{roll(i, "roller")}</Fld>
                  <Fld label="Type of work"><select value={l.work} onChange={(e) => setL(i, { work: e.target.value })} className={input}><option value="">Choose...</option>{[...JOB_WORKS, "New roll", ...(l.work && l.work !== "New roll" && !JOB_WORKS.includes(l.work) ? [l.work] : [])].map((w) => <option key={w}>{w}</option>)}</select></Fld>
                  <Fld label="Quantity"><input type="number" min={1} inputMode="numeric" value={l.qty} onChange={(e) => setL(i, { qty: numIn(e.target.value) ?? 1 })} className={input} /></Fld>
                  <Fld label="Roller job no.">{roll(i, "jobNo")}</Fld>
                </div>
                <div className="space-y-4">
                  <Fld label="Diameter (mm)">{size(i, "dia")}</Fld>
                  <Fld label="Face length (mm)">{size(i, "fl")}</Fld>
                  <Fld label="Finish dia (mm)">{size(i, "finishDia")}</Fld>
                  <Fld label="Thickness">{roll(i, "thickness")}</Fld>
                </div>
                <div className="space-y-4">
                  <Fld label="Rubber / coating">{roll(i, "rubber")}</Fld>
                  <Fld label="Hardness">{roll(i, "hardness")}</Fld>
                  <Fld label="Camber">{roll(i, "camber")}</Fld>
                  <Fld label="Journal / bearing work">{roll(i, "journalRepair")}</Fld>
                </div>
                <Fld label="Remark" wide="md:col-span-3">{roll(i, "remark")}</Fld>
              </div>
              {g.lines.length > 1 ? <div className="mt-2 text-right"><button type="button" onClick={() => set({ lines: g.lines.filter((_, k) => k !== i) })} className="text-[12px] font-semibold text-red-700 underline">Remove roller</button></div> : null}
            </div>
          ))}
        </div>
      </fieldset>

      <div>
        <div className="mb-2 flex items-center gap-3">
          <span className="text-[15px] font-semibold text-stone-900">Contacts</span>
          <button type="button" onClick={() => set({ people: [...g.people, { name: "", designation: "", email: "", phone: "", add: true, saved: null }] })} className={`ml-auto ${dashed}`}>+ Add a person</button>
        </div>
        <div className="space-y-2">
          {g.people.map((p, k) => (
            <div key={k} className="grid items-end gap-x-8 gap-y-4 rounded-xl border border-stone-300 bg-white p-4 md:grid-cols-3">
              <Fld label="Name"><input value={p.name} onChange={(e) => setP(k, { name: e.target.value })} className={input} /></Fld>
              <Fld label="Designation"><input value={p.designation} onChange={(e) => setP(k, { designation: e.target.value })} className={input} /></Fld>
              <Fld label="Email"><input value={p.email} onChange={(e) => setP(k, { email: e.target.value, saved: null })} className={input} /></Fld>
              <Fld label="Phone"><input value={p.phone} onChange={(e) => setP(k, { phone: e.target.value })} className={input} /></Fld>
              <label className="flex items-center gap-2 pb-2 text-[13px] font-semibold"><input type="checkbox" checked={p.add} onChange={(e) => setP(k, { add: e.target.checked })} /> Save to company contacts</label>
            </div>
          ))}
        </div>
      </div>

      {err ? <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-800">{err}</div> : null}
      <div className="flex items-center gap-3">
        <button type="button" disabled={busy || reading || (existing ? !g.path : !!g.dup && !again)} onClick={() => save(existing ?? undefined)} className={red}>{busy ? "Saving..." : existing ? "Save the copy" : "Save challan"}</button>
        <a href={back} className="text-[13px] font-semibold text-stone-600 underline hover:text-red-700">Cancel</a>
      </div>
    </div>
  );
}
