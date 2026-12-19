"use client";
import { useEffect, useRef, useState } from "react";
import CompanyBox from "@/components/CompanyBox";
import { useArrowPick } from "@/components/useArrowPick";
import { useRouter } from "next/navigation";
import { EMPTY_PO_FIELDS, type PoFields } from "@/lib/poFields";
import PoCandidateCard from "@/components/PoCandidateCard";
import PoMatch from "@/components/PoMatch";
import { score, type Candidate, type WantLine } from "@/lib/poCandidate";

const input = "w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 text-[14px] focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500";
const lab = "mb-1 block text-[12px] font-semibold text-stone-700";

interface Match { enquiryId: number; company: string; label: string; quotations: string[]; why: string[]; score: number; otherCompany?: boolean; typ?: string }
interface Extra { delivery_date: string; payment_terms: string; gst_no: string; contact: string; bill_address: string; delivery_address: string; job_card_no: string; challan_in_no: string; challan_in_date: string }
export interface PoLine { description: string; roller: string; work: string; dia: string; fl: string; qty: string; rate: string; hsn: string }
interface DocLine { description: string; qty: number; rate: number; dia: number | null; fl: number | null; roller: string; work: string }
interface Cmp { quote: { label: string; subtotal: number; gstPct: number; paymentTerms: string; delivery: string; lines: DocLine[] } | null; pi: { label: string; amount: number | null; gstPct: number; terms: string; lines: DocLine[] } | null }
interface Read { quoteRef?: string; quoteRefDate?: string; quoteRefEnquiry?: number | null; fileEnquiry?: number | null; newCompany?: string; warnings?: string[]; billName: string; lines: PoLine[]; gstPct: number | null; notes: string; extra: Extra; readWith: "text" | "vision" | "none"; poNo: string; date: string; value: number | null; company: { id: number; name: string } | null; verdict: "likely" | "unclear" | "no_enquiry_on_file"; matches: Match[]; note: string; mismatch: { found: string; chosen: string } | null }
interface Pick { id: number; company: string; label: string; typ?: string | null; isNew?: boolean }
interface Hit { id: number; enquiry_no: string | null; company: string; d: string | null; subject: string | null; typ?: string | null }

/**
 * Upload a PO: the file is the PO (a photo, PDF, Word, anything). The app reads it and says which company, enquiry and quotation it belongs to;
 * you confirm with one click. Number, date and value are filled from the file and can be changed; they are optional.
 */
function Fld({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><label className={lab}>{label}</label>{children}</div>;
}

export default function PoUpload({ preset, editId, back, initial, hasFile, initialCustom, initialLines }: {
  preset: Pick | null; editId?: number | null; back: string; hasFile?: boolean;
  initial?: PoFields; initialCustom?: { label: string; value: string }[]; initialLines?: PoLine[];
}) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [err, setErr] = useState("");
  const [thumb, setThumb] = useState("");
  const [pick, setPick] = useState<Pick | null>(preset);
  const [read, setRead] = useState<Read | null>(null);
  const [choosing, setChoosing] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [f, setF] = useState<PoFields>(initial ?? EMPTY_PO_FIELDS);
  const set = (p: Partial<PoFields>) => setF((x) => ({ ...x, ...p }));
  // a company not in the app yet: its type of work follows the order lines until changed here
  const [newTyp, setNewTyp] = useState<"" | "jobwork" | "new_roll">("");
  const startNew = (company: string) => { setPick({ id: 0, company, label: "", typ: null, isNew: true }); setChoosing(false); setQ(""); setHits([]); };
  // fields the person adds: a name and a value, kept with the PO
  const [custom, setCustom] = useState<{ label: string; value: string }[]>(initialCustom ?? []);
  const setC = (i: number, p: Partial<{ label: string; value: string }>) => setCustom((c) => c.map((x, k) => (k === i ? { ...x, ...p } : x)));

  // what was ordered: one row per roller, read from the PO and editable; beside each row what we quoted and what the PI says
  const [lines, setLines] = useState<PoLine[]>(initialLines ?? []);
  const [cmp, setCmp] = useState<Cmp | null>(null);
  const [gstPct, setGstPct] = useState(18);
  const typeOfNew = newTyp || (lines.some((l) => l.work === "New roll") && !lines.some((l) => ["Re-coating", "Grinding", "Repair"].includes(l.work)) ? "new_roll" : "jobwork");
  const jobwork = pick?.isNew ? typeOfNew === "jobwork" : pick?.typ === "jobwork";
  const setL = (i: number, p: Partial<PoLine>) => setLines((l) => l.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const NEW_LINE: PoLine = { description: "", roller: "", work: "", dia: "", fl: "", qty: "1", rate: "", hsn: "" };
  useEffect(() => {
    if (!pick || pick.isNew) { setCmp(null); return; }
    let alive = true;
    void fetch(`/api/po-compare?enquiry=${pick.id}`).then((r) => r.json()).then((j) => { if (alive) setCmp(j as Cmp); }).catch(() => undefined);
    return () => { alive = false; };
  }, [pick?.id]);
  const nz = (v: string) => { const x = parseFloat(String(v).replace(/,/g, "")); return Number.isFinite(x) ? x : 0; };
  const nm = (v: string) => v.toLowerCase().replace(/\b(new|roll|roller|rolls)\b/g, " ").replace(/[^a-z0-9]+/g, " ").trim();
  const basic = lines.reduce((a, l) => a + nz(l.qty) * nz(l.rate), 0);
  const [payFrom, setPayFrom] = useState("");
  useEffect(() => {
    if (f.payment_terms.trim() || editId || !file) return;   // nothing is filled in before a PO file is chosen
    const t = cmp?.pi?.terms?.trim() ? { v: cmp.pi.terms.trim(), from: cmp.pi.label } : cmp?.quote?.paymentTerms?.trim() ? { v: cmp.quote.paymentTerms.trim(), from: cmp.quote.label } : null;
    if (t) { setF((x) => (x.payment_terms ? x : { ...x, payment_terms: t.v })); setPayFrom(t.from); }
  }, [cmp, file]);

  // what was read from the PO fills only the boxes that are still empty: nothing already typed or saved is overwritten
  const fillFrom = (rd: Read) => {
    const ex = rd.extra;
    setF((x) => ({
      ...x, po_no: x.po_no || rd.poNo, po_date: x.po_date || rd.date, value: x.value || (rd.value ? String(rd.value) : ""), delivery_date: x.delivery_date || ex.delivery_date, payment_terms: x.payment_terms || ex.payment_terms,
      bill_name: x.bill_name || rd.billName || rd.company?.name || "", notes: x.notes || rd.notes, gst_no: x.gst_no || ex.gst_no, contact: x.contact || ex.contact, bill_address: x.bill_address || ex.bill_address, delivery_address: x.delivery_address || ex.delivery_address,
      job_card_no: x.job_card_no || ex.job_card_no, challan_in_no: x.challan_in_no || ex.challan_in_no, challan_in_date: x.challan_in_date || ex.challan_in_date,
    }));
    if (rd.lines?.length) setLines((cur) => (cur.length ? cur : rd.lines));
    if (rd.gstPct) setGstPct(rd.gstPct);
  };

  // opening a saved PO whose details were never filled in: read its saved file and offer what it says (nothing is saved until you press Save)
  const [refilled, setRefilled] = useState(false);
  useEffect(() => {
    if (!editId || !hasFile) return;
    const missing = !(initial?.po_no && initial?.po_date && initial?.value) || !(initialLines && initialLines.length);
    if (!missing) return;
    let alive = true;
    setReading(true);
    void fetch(`/api/po-reread?po=${editId}`).then((r) => r.json()).then((j) => { if (alive && j.read) { const rd = j.read as Read; setRead(rd); fillFrom(rd); setRefilled(true); } }).catch(() => undefined).finally(() => { if (alive) setReading(false); });
    return () => { alive = false; };
  }, [editId]);

  const choose = async (file: File | null) => {
    setFile(file); setErr(""); setRead(null); setThumb(file && /^image\//.test(file.type) ? URL.createObjectURL(file) : "");
    if (!file) return;
    if (!editId && !preset) setPick(null); // a different file: found again
    setReading(true);
    try {
      const fd = new FormData(); fd.set("file", file); if (preset) fd.set("enquiry_id", String(preset.id));
      const r = await fetch("/api/po-read", { method: "POST", body: fd });
      const j = await r.json();
      if (r.ok && j.read) {
        const rd = j.read as Read; setRead(rd);
        fillFrom(rd);
        const top = rd.matches[0];
        // with no enquiry chosen yet, a clear match is taken as the suggestion (the person still confirms by saving)
        // a company that is not in the app yet: offered as a new one straight away (it can still be changed)
        if (!editId && !preset) {
          if (rd.newCompany) startNew(rd.newCompany);
          else if (top && rd.verdict === "likely") setPick({ id: top.enquiryId, company: top.company, label: top.label, typ: top.typ });
          else setChoosing(true);
        }
      }
    } catch { /* the file can still be saved by hand */ }
    setReading(false);
  };

  const search = async (v: string) => {
    setQ(v);
    if (v.trim().length < 2) { setHits([]); return; }
    const r = await fetch(`/api/enquiry-search?q=${encodeURIComponent(v.trim())}`); const j = await r.json(); setHits(j.rows ?? []);
  };

  const nav = useArrowPick(hits.length, (i) => { const h = hits[i]; choosePick({ id: h.id, company: h.company, label: h.subject ?? "", typ: h.typ }); }, q);
  const submit = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (!editId && !file) { setErr("Choose the PO file first."); return; }
    if (!pick) { setErr("Say which company this PO is for: pick one at the top, or add it as a new company."); setChoosing(true); return; }
    if (pick.isNew && pick.company.trim().length < 3) { setErr("Type the company name at the top."); return; }
    setBusy(true); setErr("");
    const fd = new FormData(ev.currentTarget);
    if (pick.isNew) { fd.set("new_company", pick.company.trim()); fd.set("new_type", typeOfNew); } else fd.set("enquiry_id", String(pick.id));
    fd.set("extra_json", JSON.stringify(custom));
    fd.set("lines_json", JSON.stringify(lines));
    if (editId) fd.set("edit_id", String(editId));
    if (file) fd.set("file", file); else fd.delete("file");
    try {
      const r = await fetch("/api/po-upload", { method: "POST", body: fd });
      const j = await r.json();
      if (!r.ok || j.error) { setErr(j.error ?? "Could not save the PO."); setBusy(false); return; }
      router.push(back);
      router.refresh();
    } catch { setErr("Could not reach the app. Try again."); setBusy(false); }
  };

  const picked = read?.matches.find((m) => m.enquiryId === pick?.id);

  // for every enquiry suggested (or searched, or chosen): its journey and the rate of each roller, to match the PO exactly
  const [cands, setCands] = useState<Record<number, Candidate>>({});
  const wantIds = [...new Set([...(pick && !pick.isNew && pick.id > 0 ? [pick.id] : []), ...(read?.matches.map((m) => m.enquiryId) ?? []), ...hits.slice(0, 6).map((h) => h.id)])];
  useEffect(() => {
    const missing = wantIds.filter((id) => !cands[id]);
    if (editId || !missing.length) return;
    void fetch(`/api/po-candidates?ids=${missing.slice(0, 12).join(",")}`).then((r) => r.json()).then((j: { rows?: Candidate[] }) => setCands((c) => ({ ...c, ...Object.fromEntries((j.rows ?? []).map((x) => [x.id, x])) }))).catch(() => undefined);
  }, [wantIds.join(",")]);
  const want: WantLine[] = lines.map((l) => ({ roller: l.roller, work: l.work, dia: nz(l.dia), fl: nz(l.fl), qty: nz(l.qty), rate: nz(l.rate) })).filter((w) => w.roller || w.dia || w.rate);
  const fit = (id: number) => { const c = cands[id]; if (!c) return 0; const s = score(want, c); return s.rates * 100 + s.sizes; };
  const others = [...(read?.matches ?? [])].filter((m) => m.enquiryId !== pick?.id).sort((a, b) => fit(b.enquiryId) - fit(a.enquiryId));
  // only an order that agrees on the basics is offered: the quotation the PO names, or its rate or size (both, for another company)
  const agrees = (m: Match) => {
    if (m.enquiryId === read?.quoteRefEnquiry || m.enquiryId === read?.fileEnquiry || !want.length) return true;
    const c = cands[m.enquiryId]; if (!c) return false;
    const s = score(want, c);
    return m.otherCompany ? s.rates > 0 && s.sizes > 0 : s.rates > 0 || s.sizes > 0;
  };
  const sure = others.filter(agrees), rest = others.filter((m) => !agrees(m));
  const checking = others.some((m) => !cands[m.enquiryId]);
  const [showRest, setShowRest] = useState(false);
  const asOptions = (list: typeof others) => list.map((m) => ({ id: m.enquiryId, company: m.company || "Company", label: m.label, why: m.why[0], other: m.otherCompany, named: m.enquiryId === read?.quoteRefEnquiry, holds: m.enquiryId === read?.fileEnquiry }));
  const take = (id: number) => { const m = others.find((x) => x.enquiryId === id); if (m) choosePick({ id, company: m.company, label: m.label, typ: m.typ }); };
  // the PO on screen, as one column of the comparison
  const thisPo = { quoteRef: read?.quoteRef ?? "", company: read?.company?.name || read?.billName || "", gst: gstPct, no: f.po_no, date: f.po_date, rows: lines.map((l) => ({ description: l.description || [l.roller, l.work].filter(Boolean).join(" "), qty: nz(l.qty) || 1, rate: nz(l.rate), dia: nz(l.dia) || null, fl: nz(l.fl) || null })), value: nz(f.value), payment: f.payment_terms, delivery: f.delivery_date };
  const choosePick = (p: Pick) => { setPick(p); setChoosing(false); setQ(""); setHits([]); };

  return (
    <form onSubmit={submit} className="mx-auto max-w-5xl space-y-9">
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); const x = e.dataTransfer.files?.[0]; if (x) void choose(x); }}
        onClick={() => ref.current?.click()}
        className={`flex min-h-[10rem] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition ${over ? "border-red-500 bg-red-50" : file ? "border-emerald-500 bg-emerald-50" : "border-stone-300 bg-white hover:border-red-400"}`}>
        <input ref={ref} type="file" name="file" className="hidden" onChange={(e) => void choose(e.target.files?.[0] ?? null)} />
        {file ? (
          <>
            {thumb ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={thumb} alt="" className="mb-2 max-h-32 rounded-md border border-stone-300" /> : null}
            <div className="text-[15px] font-semibold text-emerald-900">{file.name}</div>
            <div className="text-[12.5px] text-stone-600">{(file.size / 1024 / 1024).toFixed(file.size > 1024 * 1024 ? 1 : 2)} MB · click to choose a different file</div>
          </>
        ) : (
          <>
            <div className="text-[17px] font-semibold text-stone-900">{editId && hasFile ? "Choose a new PO file (only if you want to replace the old one)" : "Choose the PO file"}</div>
            <div className="mt-1 text-[13px] text-stone-600">or drop it here. A photo, PDF, Word, Excel: any file.</div>
          </>
        )}
      </div>

      {reading ? <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-[14px] text-sky-950">{editId ? "Reading the saved PO file to fill in the empty details..." : "Reading the PO and finding the company, enquiry and quotation..."}</div> : null}
      {read?.warnings?.length ? <div className="rounded-xl border border-amber-400 bg-amber-50 px-4 py-3 text-[14px] text-amber-950"><b>Check these before saving:</b><ul className="ml-5 list-disc">{read.warnings.map((w) => <li key={w}>{w}</li>)}</ul></div> : null}
      {refilled ? <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-[14px] text-emerald-950">The empty details were filled in from the saved PO file. Check them, change anything that is wrong, and press <b>Save changes</b>. Nothing is saved until you do.</div> : null}

      {/* where it will be saved, and why */}
      {!editId && !reading && (file || !preset) ? (   // opened for a known enquiry: a blank page until the file is chosen
        <div className="rounded-2xl border border-stone-300 bg-white p-4">
          <div className="text-[12px] font-bold uppercase tracking-wide text-stone-600">This PO is for{pick?.isNew ? ": a new company" : ""}</div>
          {/* the quotation the PO itself names */}
          {read?.quoteRef ? (read.quoteRefEnquiry ? (
            <div className="mt-2 rounded-lg border border-emerald-500 bg-emerald-50 px-3 py-2 text-[14px] text-emerald-950">✓ The PO says it is against your quotation <b>{read.quoteRef}</b>. That quotation is in the app.</div>
          ) : (
            <div className="mt-2 rounded-lg border-2 border-amber-500 bg-amber-50 px-3 py-2.5 text-[14px] text-amber-950">
              <div>The PO says it is against your quotation <b>{read.quoteRef}</b>{read.quoteRefDate ? ` dated ${new Date(read.quoteRefDate + "T00:00:00").toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : ""}.</div>
              <div className="font-bold">That quotation is not in the app. Add it first, then this PO matches it.</div>
              <div className="mt-2 flex flex-wrap gap-2">
                <a href={pick && !pick.isNew && pick.id > 0 ? `/quotes/upload?enquiry=${pick.id}` : "/quotes/upload"} target="_blank" rel="noreferrer" className="rounded-md bg-red-600 px-3 py-1.5 text-[13px] font-bold text-white hover:bg-red-700">1. Upload that quotation</a>
                <button type="button" onClick={() => void choose(file)} className="rounded-md border border-stone-400 bg-white px-3 py-1.5 text-[13px] font-bold hover:border-red-400">2. Check again</button>
              </div>
            </div>
          )) : null}
          {pick?.isNew ? (
            <div className="mt-2 flex flex-wrap items-end gap-3">
              <div className="min-w-[16rem] flex-1"><Fld label="Company name"><CompanyBox value={pick.company} onChange={(v) => setPick({ ...pick, company: v })} className={input} autoFocus={!pick.company} /></Fld></div>
              <div className="w-44"><Fld label="Type of work"><select value={typeOfNew} onChange={(e) => setNewTyp(e.target.value as "jobwork" | "new_roll")} className={input}><option value="jobwork">Job work</option><option value="new_roll">New roll</option></select></Fld></div>
              <button type="button" onClick={() => setChoosing((v) => !v)} className="rounded-md border border-stone-300 px-3 py-2 text-[13px] font-semibold hover:border-red-400">Change</button>
              <div className="w-full text-[12.5px] text-stone-600">Save PO adds this company and makes its enquiry.</div>
            </div>
          ) : pick ? (
            <div className="mt-2 space-y-2">
              {!choosing ? <PoMatch options={[{ id: pick.id, company: pick.company, label: pick.label, why: picked?.why.slice(0, 3).join(" · "), named: pick.id === read?.quoteRefEnquiry, holds: pick.id === read?.fileEnquiry }]} picked={pick.id} onPick={() => undefined} key={pick.id} want={want} po={thisPo} cands={cands} /> : <div className="text-[15px] font-semibold text-stone-900">{pick.company} <span className="text-[13px] font-normal text-stone-700">{pick.label}</span></div>}
              <button type="button" onClick={() => setChoosing((v) => !v)} className="rounded-md border border-stone-300 px-3 py-1.5 text-[13px] font-semibold hover:border-red-400">{choosing ? "Close" : others.length ? `Change · see ${others.length} other match${others.length > 1 ? "es" : ""}` : "Change"}</button>
            </div>
          ) : <div className="mt-1 text-[14px] text-stone-700">{read?.note || (read ? "Pick the order below." : "Choose the file and I will find it, or pick the company yourself below.")}</div>}
          {read?.mismatch ? <div className="mt-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-[13px] text-amber-950">The PO looks like it is from <b>{read.mismatch.found}</b>, not {read.mismatch.chosen}. Check before you save.</div> : null}

          {choosing || !pick ? (
            <div className="mt-3 space-y-2 border-t border-stone-200 pt-3">
              {others.length ? (
                <>
                  {checking ? <div className="text-[13px] text-stone-600">Checking the orders in the app...</div> : sure.length ? (
                    <>
                      <div className="text-[12.5px] font-semibold text-stone-700">Matches this PO</div>
                      <PoMatch options={asOptions(sure)} picked={null} onPick={take} want={want} po={thisPo} cands={cands} />
                    </>
                  ) : <div className="rounded-lg border border-amber-500 bg-amber-50 px-3 py-2 text-[13.5px] text-amber-950"><b>No {pick ? "other " : ""}order in the app matches this PO.</b> None has the same size or rate. Use the button at the bottom to make a new order from this PO.</div>}
                  {rest.length && !checking ? (
                    <>
                      <button type="button" onClick={() => setShowRest((v) => !v)} className="text-[12.5px] font-semibold text-stone-600 underline">{showRest ? "Hide" : `See ${rest.length} other order${rest.length > 1 ? "s" : ""} that do${rest.length > 1 ? "" : "es"} not match`}</button>
                      {showRest ? <PoMatch options={asOptions(rest)} picked={null} onPick={take} want={want} po={thisPo} cands={cands} /> : null}
                    </>
                  ) : null}
                </>
              ) : null}
              <div className="text-[12.5px] font-semibold text-stone-700">Or search a company</div>
              <input value={q} onChange={(e) => void search(e.target.value)} onKeyDown={nav.onKeyDown} placeholder="Company name..." className={input} />
              {hits.map((h, i) => {
                const take = () => choosePick({ id: h.id, company: h.company, label: h.subject ?? "", typ: h.typ });
                return <div key={h.id} data-pick={i === nav.sel ? "on" : undefined} onMouseEnter={() => nav.setSel(i)} className={i === nav.sel ? "rounded-xl ring-2 ring-red-500" : ""}>{cands[h.id] ? <PoCandidateCard c={cands[h.id]} want={want} onPick={take} /> : (
                  <button type="button" onClick={take} className="block w-full rounded-lg border border-stone-200 px-3 py-1.5 text-left text-[13px] hover:border-red-400"><b>{h.company}</b> <span className="text-stone-600">{h.d} · {h.subject}</span></button>
                )}</div>;
              })}
              <button type="button" onClick={() => startNew(q.trim() || read?.newCompany || read?.company?.name || read?.billName || "")} className="rounded-md border border-dashed border-emerald-600 px-3 py-2 text-[13px] font-semibold text-emerald-900 hover:bg-emerald-50">
                + {q.trim().length >= 3 ? `Add “${q.trim()}” as a new company` : read?.company ? `New enquiry for ${read.company.name}` : "Add a new company"}
              </button>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* what was ordered, line by line, with what we quoted and what the PI says beside it */}
      <div>
        <div className="mb-2 flex flex-wrap items-center gap-3">
          <span className="text-[15px] font-semibold text-stone-900">What was ordered</span>
          <button type="button" onClick={() => setLines((l) => [...l, { ...NEW_LINE }])} className="ml-auto rounded-md border border-dashed border-stone-400 px-3 py-1 text-[12.5px] font-semibold text-stone-700 hover:border-red-400 hover:text-red-700">+ Add a line</button>
        </div>
        {lines.length === 0 ? <div className="rounded-xl border border-dashed border-stone-300 px-4 py-5 text-center text-[13px] text-stone-600">No order lines yet. They fill in from the PO, or add them yourself.</div> : null}
        <div className="space-y-3">
          {lines.map((l, i) => {
            return (
              <div key={i} className="rounded-xl border border-stone-300 bg-white p-3">
                <div className="grid gap-3 sm:grid-cols-6">
                  <div className="sm:col-span-2"><label className={lab}>Roller</label><input value={l.roller} onChange={(e) => setL(i, { roller: e.target.value })} className={input} /></div>
                  <div><label className={lab}>Type of work</label><select value={l.work} onChange={(e) => setL(i, { work: e.target.value })} className={input}><option value="">Not set</option><option>New roll</option><option>Re-coating</option><option>Grinding</option><option>Repair</option></select></div>
                  <div><label className={lab}>Diameter x length (mm)</label><div className="flex items-center gap-1"><input value={l.dia} onChange={(e) => setL(i, { dia: e.target.value })} inputMode="decimal" className={input} /><span>x</span><input value={l.fl} onChange={(e) => setL(i, { fl: e.target.value })} inputMode="decimal" className={input} /></div></div>
                  <div><label className={lab}>Quantity</label><input value={l.qty} onChange={(e) => setL(i, { qty: e.target.value })} inputMode="decimal" className={input} /></div>
                  <div><label className={lab}>Rate each (Rs)</label><input value={l.rate} onChange={(e) => setL(i, { rate: e.target.value })} inputMode="decimal" className={input} /></div>
                </div>
                <div className="mt-3 grid gap-3 sm:grid-cols-[1fr_auto]">
                  <div><label className={lab}>Description (as on the PO)</label><textarea value={l.description} onChange={(e) => setL(i, { description: e.target.value })} rows={2} className={input} /></div>
                  <div className="flex flex-col items-end justify-between gap-2"><span className="text-[13px] font-semibold tabular-nums text-stone-900">Amount ₹{Math.round(nz(l.qty) * nz(l.rate)).toLocaleString("en-IN")}</span><button type="button" onClick={() => setLines((x) => x.filter((_, k) => k !== i))} className="text-[12px] font-semibold text-red-700 underline">Remove line</button></div>
                </div>
              </div>
            );
          })}
        </div>
        {lines.length ? (
          <div className="mt-3 flex flex-wrap items-center justify-end gap-x-6 gap-y-1 text-[13px] text-stone-800">
            <span>Order total <b className="tabular-nums">₹{Math.round(basic).toLocaleString("en-IN")}</b> + GST {gstPct}% = <b className="tabular-nums">₹{Math.round(basic * (1 + gstPct / 100)).toLocaleString("en-IN")}</b></span>
          </div>
        ) : null}
      </div>

      {/* all the order details: one clean grid of three columns, no headings, plenty of space. Filled from the file where it could be read; everything is optional. */}
      <div className="grid gap-x-8 gap-y-8 px-1 sm:grid-cols-2 lg:grid-cols-3">
        <Fld label={jobwork ? "PO / Job order no." : "PO number"}><input name="po_no" value={f.po_no} onChange={(e) => set({ po_no: e.target.value })} className={input} /></Fld>
        <Fld label="PO date"><input type="date" name="po_date" value={f.po_date} onChange={(e) => set({ po_date: e.target.value })} className={input} /></Fld>
        <Fld label="PO value (Rs)"><input name="value" inputMode="decimal" value={f.value} onChange={(e) => set({ value: e.target.value })} className={input} /></Fld>
        <Fld label="Delivery date"><input type="date" name="delivery_date" value={f.delivery_date} onChange={(e) => set({ delivery_date: e.target.value })} className={input} /></Fld>
        <Fld label="Payment terms"><input name="payment_terms" value={f.payment_terms} onChange={(e) => { set({ payment_terms: e.target.value }); setPayFrom(""); }} className={input} />{payFrom ? <div className="mt-1 text-[12px] text-stone-600">The PO does not state it: taken from {payFrom}. Change it if the PO says otherwise.</div> : null}</Fld>
        <Fld label="Received by"><select name="received_via" value={f.received_via} onChange={(e) => set({ received_via: e.target.value })} className={input}><option value="email">Email</option><option value="whatsapp">WhatsApp</option><option value="post">Post / by hand</option></select></Fld>
        {jobwork ? (
          <>
            <Fld label="Challan no. (rollers came in on)"><input name="challan_in_no" value={f.challan_in_no} onChange={(e) => set({ challan_in_no: e.target.value })} className={input} /></Fld>
            <Fld label="Challan date"><input type="date" name="challan_in_date" value={f.challan_in_date} onChange={(e) => set({ challan_in_date: e.target.value })} className={input} /></Fld>
            <Fld label="Job card no. (ours)"><input name="job_card_no" value={f.job_card_no} onChange={(e) => set({ job_card_no: e.target.value })} placeholder="ARL/26-27/..." className={input} /></Fld>
            <Fld label="Rollers received on"><input type="date" name="received_on" value={f.received_on} onChange={(e) => set({ received_on: e.target.value })} className={input} /></Fld>
            <Fld label="Our unit"><select name="unit" value={f.unit} onChange={(e) => set({ unit: e.target.value })} className={input}><option value="">Not decided</option><option>Ghaziabad</option><option>Ahmedabad</option><option>Kheda</option></select></Fld>
            <div className="hidden lg:block" />
          </>
        ) : null}
        <Fld label="Billing name (as on the PO)"><input name="bill_name" value={f.bill_name} onChange={(e) => set({ bill_name: e.target.value })} className={input} /></Fld>
        <Fld label="Buyer GST no."><input name="gst_no" value={f.gst_no} onChange={(e) => set({ gst_no: e.target.value.toUpperCase() })} className={input} /></Fld>
        <Fld label="Contact person"><input name="contact" value={f.contact} onChange={(e) => set({ contact: e.target.value })} className={input} /></Fld>
        <Fld label="Billing address"><textarea name="bill_address" rows={3} value={f.bill_address} onChange={(e) => set({ bill_address: e.target.value })} className={input} /></Fld>
        <Fld label="Delivery address"><textarea name="delivery_address" rows={3} value={f.delivery_address} onChange={(e) => set({ delivery_address: e.target.value })} className={input} /></Fld>
        <Fld label="Special conditions / notes"><textarea name="notes" rows={3} value={f.notes} onChange={(e) => set({ notes: e.target.value })} className={input} /></Fld>
        {custom.map((c, i) => (
          <div key={i}>
            <div className="mb-1 flex items-center gap-2">
              <input value={c.label} onChange={(e) => setC(i, { label: e.target.value })} placeholder="Field name" className="min-w-0 flex-1 border-b border-dashed border-stone-300 bg-transparent px-0.5 py-0.5 text-[12px] font-semibold text-stone-700 focus:border-red-500 focus:outline-none" />
              <button type="button" onClick={() => setCustom((x) => x.filter((_, k) => k !== i))} className="text-[12px] font-semibold text-red-700 underline">Remove</button>
            </div>
            <input value={c.value} onChange={(e) => setC(i, { value: e.target.value })} className={input} />
          </div>
        ))}
        <div className="flex items-end"><button type="button" onClick={() => setCustom((x) => [...x, { label: "", value: "" }])} className="rounded-md border border-dashed border-stone-400 px-4 py-2 text-[13px] font-semibold text-stone-700 hover:border-red-400 hover:text-red-700">+ Add a field</button></div>
      </div>

      {err ? <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-800">{err}</div> : null}
      <div className="flex items-center gap-3">
        <button disabled={busy || reading} className="rounded-lg bg-red-600 px-6 py-2.5 text-[14px] font-semibold text-white hover:bg-red-700 disabled:opacity-50">{busy ? "Saving..." : editId ? "Save changes" : "Save PO"}</button>
        <a href={back} className="text-[13px] font-semibold text-stone-600 underline hover:text-red-700">Cancel</a>
      </div>
    </form>
  );
}
