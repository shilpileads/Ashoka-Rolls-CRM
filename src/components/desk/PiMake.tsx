"use client";
import { useEffect, useRef, useState } from "react";
import CompanyBox from "@/components/CompanyBox";
import { JOB_WORKS, jobKinds } from "@/lib/workTypes";
import type { ChallanGuess, ChallanLine } from "@/lib/challanTypes";
import { useRouter } from "next/navigation";
import { DocView, type Doc } from "@/components/desk/DocView";
import PiMatch, { type Basis, type Match } from "@/components/desk/PiMatch";
import type { PiFilesRead, ReadLine } from "@/lib/piRead";
import type { OrderRow, PiLink } from "@/lib/piTypes";

const input = "w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 text-[14px] focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500";
const cell = "w-full rounded border border-stone-300 bg-white px-2 py-1.5 text-[13.5px] focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500";
const lab = "mb-1 block text-[12px] font-semibold text-stone-700";
const red = "rounded-lg bg-red-600 px-6 py-2.5 text-[14px] font-semibold text-white hover:bg-red-700 disabled:opacity-50";
const dashed = "rounded-md border border-dashed border-stone-400 px-3 py-1 text-[12.5px] font-semibold text-stone-700 hover:border-red-400 hover:text-red-700";
const th = "border-b border-stone-300 bg-stone-50 px-2 py-2 text-left text-[11.5px] font-bold uppercase tracking-wide text-stone-600";
const SOURCES = ["Verbal (told to sales manager)", "Phone call", "WhatsApp", "Visit", "Email"];
const WORKS = ["New roll", ...JOB_WORKS];
const KINDS = [["po", "PO / job order"], ["challan", "Challan"], ["drawing", "Drawing"], ["other", "Other paper"]] as const;
const fileKey = (f: File) => f.name + f.size;
const blankLine = (): ReadLine => ({ description: "", roller: "", work: "", dia: "", fl: "", qty: "1", rate: "" });
const post = async (url: string, body: unknown) => {
  const j = await (await fetch(url, body instanceof FormData ? { method: "POST", body } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  if (j.error) throw new Error(j.error);
  return j;
};
function Fld({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return <div className={wide ? "md:col-span-3" : undefined}><label className={lab}>{label}</label>{children}</div>;
}

/**
 * Make a PI here. Upload the PO or drawings and the boxes fill themselves (or just type), say who it is for,
 * and the PI form opens with the rows already in it. Nothing is saved until "Continue to the PI".
 */
export default function PiMake({ managers, company }: { managers: { id: number; name: string }[]; company?: string }) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]), [types, setTypes] = useState<Record<string, string>>({}), [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false), [reading, setReading] = useState(false), [err, setErr] = useState(""), [warnings, setWarnings] = useState<string[]>([]);
  const [mgr, setMgr] = useState(""), [src, setSrc] = useState(SOURCES[0]);
  const [mk, setMk] = useState({ company: company ?? "", work: "job_work", subject: "", poNo: "", poDate: "", gstNo: "", address: "", contact: "", paymentTerms: "", value: "", challanNo: "", challanDate: "" });
  const [lines, setLines] = useState<ReadLine[]>([]);
  const [extra, setExtra] = useState<{ label: string; value: string }[]>([]);
  const [match, setMatch] = useState<Match>({ options: [], suggested: null });
  const [chosen, setChosen] = useState<Basis | null>(null), [poRows, setPoRows] = useState<Record<number, OrderRow[] | "reading">>({});
  const [pick, setPick] = useState<number | "new">("new");
  const [own, setOwn] = useState<Doc | null>(null); // one of the files just added, opened here
  const [urls, setUrls] = useState<Record<string, Doc>>({});
  const see = (f: File) => setOwn((x) => (x?.label === f.name ? null : urls[fileKey(f)] ?? null));
  const matched = useRef("");
  const [refs, setRefs] = useState<string[]>([]);
  const [declared, setDeclared] = useState(0);
  const [ourGst, setOurGst] = useState(""); // the works the papers were sent to
  // what a try that failed half way already made is not made again on the next press
  const made = useRef<{ enquiryId: number | null; poId: number | null; sent: Set<File>; noChallan?: boolean }>({ enquiryId: null, poId: null, sent: new Set() });

  const set = (p: Partial<typeof mk>) => setMk((x) => ({ ...x, ...p }));
  const setL = (i: number, p: Partial<ReadLine>) => setLines((x) => x.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const hasPo = files.some((f) => types[fileKey(f)] === "po");
  // the order in hand, and where the PI takes its rows and prices from
  const det = typeof pick === "number" ? match.details?.[pick] : undefined;
  const read = det?.po && !det.po.lines.length ? poRows[det.po.id] : undefined;
  const rowsOfPo: OrderRow[] = det?.po ? (det.po.lines.length ? det.po.lines : Array.isArray(read) ? read : []) : [];
  // what the files just added say: one column of the comparison
  const main = files.find((f) => types[fileKey(f)] === "po") ?? files.find((f) => types[fileKey(f)] === "challan") ?? files[0];
  const isPo = !!main && types[fileKey(main)] === "po", isCh = !!main && types[fileKey(main)] === "challan";
  const upload = main ? {
    kind: (KINDS.find(([v]) => v === types[fileKey(main)])?.[1] ?? "paper").toLowerCase(),
    no: isCh ? mk.challanNo : isPo ? mk.poNo : "", date: isCh ? mk.challanDate : isPo ? mk.poDate : "",
    rows: lines.filter((l) => l.description.trim() || l.roller.trim()).map((l) => ({ description: l.description || l.roller, qty: +l.qty || 1, rate: +l.rate || 0, dia: +l.dia || null, fl: +l.fl || null })),
    declared, payment: mk.paymentTerms, value: isPo ? +mk.value.replace(/,/g, "") || 0 : 0, see: urls[fileKey(main)] ?? null,
  } : null;
  const auto: Basis = hasPo ? "files" : rowsOfPo.some((r) => r.rate > 0) ? "po" : det?.quote ? "quote" : det?.po && rowsOfPo.length ? "po" : "files";
  const basis: Basis = chosen ?? auto;
  useEffect(() => { setChosen(null); }, [pick]);
  // a PO saved without its lines: its prices are read from the kept file
  useEffect(() => {
    const po = det?.po;
    if (!po || po.lines.length || !po.file || hasPo || poRows[po.id]) return;
    setPoRows((x) => ({ ...x, [po.id]: "reading" }));
    void post("/api/pi-read", { action: "polines", poId: po.id }).then((j) => setPoRows((x) => ({ ...x, [po.id]: j.rows as OrderRow[] }))).catch(() => setPoRows((x) => ({ ...x, [po.id]: [] })));
  }, [det, hasPo, poRows]);

  const add = async (more: File[]) => {
    const all = [...files, ...more.filter((f) => !files.some((g) => g.name === f.name && g.size === f.size))].slice(0, 8);
    if (all.length === files.length) return;
    setUrls(Object.fromEntries(all.map((f) => [fileKey(f), { label: f.name, href: URL.createObjectURL(f), type: f.type.startsWith("image/") ? "image" as const : f.type === "application/pdf" ? "pdf" as const : "link" as const }])));
    setFiles(all); setErr(""); setReading(true); setSrc((s) => (s === SOURCES[0] ? "WhatsApp" : s));
    try {
      const fd = new FormData(); for (const f of all) fd.append("files", f);
      const j = await post("/api/pi-read", fd);
      const r = j.read as PiFilesRead;
      setTypes(Object.fromEntries(all.map((f, i) => [fileKey(f), r.files[i]?.type ?? "other"])));
      // what the files say fills the boxes; a box they leave empty keeps what was typed
      setMk((x) => ({
        company: r.company || x.company, work: r.lines.length ? r.work : x.work, subject: r.subject || x.subject, poNo: r.poNo || x.poNo, poDate: r.poDate || x.poDate,
        gstNo: r.gstNo || x.gstNo, address: r.address || x.address, contact: r.contact || x.contact, paymentTerms: r.paymentTerms || x.paymentTerms, value: r.value || x.value,
        challanNo: r.challanNo || x.challanNo, challanDate: r.challanDate || x.challanDate,
      }));
      if (r.lines.length) setLines(r.lines);
      setWarnings(r.warnings); setOurGst(r.ourGst); setRefs(r.refs); setDeclared(r.declared);
      // the name the app already has for this company, so it is not added a second time
      const m = j.match as Match;
      if (m.company) set({ company: m.company });
      setMatch(m); setPick(m.suggested ?? "new"); matched.current = m.company || r.company || mk.company;
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not read the files."); }
    setReading(false);
  };
  const rematch = async () => {
    if (mk.company.trim() === matched.current.trim()) return;
    matched.current = mk.company;
    try {
      const m = (await post("/api/pi-read", { action: "match", company: mk.company, poNo: mk.poNo, value: mk.value, challanNo: mk.challanNo, gstNo: mk.gstNo, refs, lines })).match as Match;
      if (m.company) { set({ company: m.company }); matched.current = m.company; }
      setMatch(m); setPick(m.suggested ?? "new");
    } catch { setMatch({ options: [], suggested: null }); setPick("new"); }
  };

  const start = async () => {
    setErr("");
    // the company was changed after the matching: match again first, so nothing is filed under the earlier one
    if (files.length && mk.company.trim() !== matched.current.trim()) { await rematch(); setErr("Check \"This PI is for\" above, then press Continue again."); return; }
    setBusy(true);
    try {
      const m = made.current, rows = lines.filter((l) => l.description.trim() || l.roller.trim());
      const kinds = jobKinds(rows.map((l) => l.work));
      const poFile = files.find((f) => types[fileKey(f)] === "po") ?? null;
      const chNo = [mk.challanNo.trim(), mk.challanDate ? mk.challanDate.split("-").reverse().join(".") : ""].filter(Boolean).join(" dt. ");
      let eid = m.enquiryId ?? (pick === "new" ? null : pick);
      // an order already on this transaction is used, not saved twice
      if (eid && !m.poId && mk.poNo.trim()) {
        const j = await (await fetch(`/api/pi-upload?enquiry=${eid}`)).json();
        const have = ((j.link as PiLink | null)?.pos ?? []).find((p) => p.no.trim().toLowerCase() === mk.poNo.trim().toLowerCase());
        if (have) m.poId = have.id;
      }
      if (!m.poId && poFile) {
        const fd = new FormData();
        if (eid) fd.append("enquiry_id", String(eid)); else { fd.append("new_company", mk.company.trim()); fd.append("new_type", mk.work === "new_roll" ? "new_roll" : "job_work"); }
        fd.append("file", poFile);
        const fields = { po_no: mk.poNo, po_date: mk.poDate, value: mk.value, payment_terms: mk.paymentTerms, gst_no: mk.gstNo, contact: mk.contact, bill_address: mk.address, bill_name: mk.company, manager_id: mgr, received_via: src === "Email" ? "email" : src === "WhatsApp" ? "whatsapp" : "post", lines_json: JSON.stringify(rows), extra_json: JSON.stringify(extra.filter((x) => x.label.trim() && x.value.trim())) };
        for (const [k, v] of Object.entries(fields)) fd.append(k, v);
        const j = await post("/api/po-upload", fd);
        eid = j.enquiryId; m.poId = j.id; m.sent.add(poFile);
      }
      if (!eid) {
        const j = await post("/api/pi-upload", { action: "start", company: mk.company, work: mk.work, kinds, subject: mk.subject, managerId: mgr ? +mgr : null, source: src });
        eid = j.enquiryId;
      }
      m.enquiryId = eid;
      await post("/api/pi-read", { action: "details", enquiryId: eid, contact: mk.contact, gstNo: mk.gstNo, address: mk.address, lines: rows, challanNo: mk.challanNo, challanDate: mk.challanDate });
      // a challan is recorded as one (number, date, the rollers received), exactly as from the challan screen, so it is not asked for again
      const chFile = files.find((f) => types[fileKey(f)] === "challan" && !m.sent.has(f));
      if (chFile && !m.noChallan) {
        try {
          const fd = new FormData(); fd.append("file", chFile); fd.append("enquiry", String(eid));
          const g = (await post("/api/challan-upload", fd)).guess as ChallanGuess;
          const read: ChallanLine[] = g.lines.length ? g.lines : rows.map((l) => ({ roller: l.roller || l.description.slice(0, 90), work: l.work, qty: +l.qty || 1, dia: +l.dia || null, finishDia: null, fl: +l.fl || null, camber: "", hardness: "", rubber: "", jobNo: "", remark: "", thickness: "", journalRepair: "" }));
          // the type of work chosen on this screen wins over what was read
          const chosen = read.map((l, i) => ({ ...l, work: (rows.length === read.length ? rows[i].work : rows.find((r) => r.roller.trim().toLowerCase() === l.roller.trim().toLowerCase())?.work) || l.work }));
          await post("/api/challan-upload", { ...g, lines: chosen, company: mk.company, challanNo: mk.challanNo || g.challanNo, date: mk.challanDate || g.date, enquiryId: eid, managerId: mgr ? +mgr : null, source: src });
          m.sent.add(chFile);
        } catch (e) {
          const why = e instanceof Error ? e.message : "it could not be read";
          if (/already in the app/i.test(why)) m.sent.add(chFile); // recorded before: nothing to add
          else { m.noChallan = true; throw new Error(`The challan could not be recorded: ${why} Press Continue again to go on; the file is still kept, and you can record it from the challan screen.`); }
        }
      }
      // the other papers are kept on the transaction: a drawing as a drawing
      for (const f of files.filter((x) => !m.sent.has(x))) {
        const fd = new FormData(); fd.append("enquiry_id", String(eid)); fd.append("files", f); fd.append("kind", types[fileKey(f)] ?? "other");
        await post("/api/enquiry-files", fd); m.sent.add(f);
      }
      // the PI form takes its rows from what was chosen: the PO, the quotation, or what was read or typed here
      const q = new URLSearchParams({ enquiry: String(eid) });
      const d = typeof pick === "number" && eid === pick ? det : undefined;
      const typed = () => rows.length && q.set("rows", JSON.stringify(rows.slice(0, 20).map((l) => [(l.description.trim() || l.roller.trim()).slice(0, 300), +l.qty || 1, +l.rate || 0])));
      if (d && basis === "po" && d.po) {
        if (d.po.lines.length) q.set("from", String(d.po.id));
        else if (rowsOfPo.length) q.set("rows", JSON.stringify(rowsOfPo.slice(0, 20).map((r) => [r.description.slice(0, 300), r.qty, r.rate])));
      } else if (!(d && basis === "quote" && d.quote)) {
        if (m.poId) q.set("from", String(m.poId)); else typed();
      }
      if (d && basis === "quote" && d.quote) q.set("basis", "quote");
      const poNo = mk.poNo.trim() || d?.po?.no || "", pod = mk.poDate || d?.po?.date || "";
      if (poNo) q.set("po", poNo);
      if (pod) q.set("pod", pod);
      if (chNo) q.set("challan", chNo);
      if (ourGst) q.set("ours", ourGst);
      router.push(`/pi/new?${q}`);
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not start."); setBusy(false); }
  };

  const box = (k: keyof typeof mk, type = "text") => <input type={type} className={input} value={mk[k]} onChange={(e) => set({ [k]: e.target.value })} />;
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div
        onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void add([...e.dataTransfer.files]); }}
        onClick={() => ref.current?.click()}
        className={`flex min-h-[8rem] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-6 text-center transition ${over ? "border-red-500 bg-red-50" : files.length ? "border-emerald-500 bg-emerald-50" : "border-stone-300 bg-white hover:border-red-400"}`}>
        <input ref={ref} type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.txt" className="hidden" onChange={(e) => { void add([...(e.target.files ?? [])]); e.target.value = ""; }} />
        <div className="text-[17px] font-semibold text-stone-900">{files.length ? "+ Add another document" : "Upload PO / challan / drawing / other documents"}</div>
        <div className="mt-1 text-[13px] text-stone-600">One or many (up to 8): hold Ctrl to pick several together, drag them in, or add them one after another. PDF or photo.</div>
      </div>
      {files.length ? (
        <ul className="!mt-3 space-y-1.5 text-[13.5px]">
          {files.map((f) => <li key={fileKey(f)} className="flex flex-wrap items-center gap-3"><span className="font-semibold text-stone-900">{f.name}</span>
            <select aria-label="What this document is" value={types[fileKey(f)] ?? "other"} onChange={(e) => setTypes({ ...types, [fileKey(f)]: e.target.value })} className="rounded border border-stone-300 bg-white px-2 py-1 text-[12.5px]">{KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <button type="button" onClick={() => see(f)} className="text-[12px] font-semibold text-stone-800 underline">View</button>
            <button type="button" disabled={busy || reading} onClick={() => { setOwn(null); setFiles(files.filter((g) => g !== f)); }} className="text-[12px] font-semibold text-red-700 underline">Remove</button></li>)}
        </ul>
      ) : null}
      {own ? <DocView doc={own} onClose={() => setOwn(null)} /> : null}
      {reading ? <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-[14px] text-sky-950">Reading the files... this can take up to a minute.</div> : null}
      {(() => { const w = warnings.filter((x) => !(basis !== "files" && x.startsWith("No price is printed"))); return w.length ? <div className="rounded-xl border border-amber-400 bg-amber-50 px-4 py-3 text-[14px] text-amber-950"><ul className="ml-4 list-disc">{w.map((x) => <li key={x}>{x}</li>)}</ul></div> : null; })()}

      {files.length && !reading && !match.options.length ? <div className="rounded-xl border border-stone-300 bg-white px-4 py-3 text-[14px] text-stone-800">{mk.company.trim().length < 3 ? "No company name was found on these papers. Type it below and its orders will show here." : <>No order of <b>{mk.company}</b> was found in the app, so this will be a new order. Check the spelling of the name if you expected one.</>}</div> : null}
      {match.options.length ? (
        <PiMatch match={match} upload={upload} adding={{ pi: "making now", ...(files.some((f) => types[fileKey(f)] === "po") ? { po: "this upload" } : {}), ...(files.some((f) => types[fileKey(f)] === "challan") ? { challan: "this upload" } : {}) }} pick={pick} onPick={setPick} basis={basis} onBasis={setChosen} hasPoFile={hasPo} poRows={rowsOfPo} reading={read === "reading"} />
      ) : null}

      <div className="grid items-start gap-x-8 gap-y-5 md:grid-cols-3">
        <Fld label="Company"><CompanyBox className={input} value={mk.company} onChange={(v) => { set({ company: v }); if (v.trim() !== matched.current.trim()) { setMatch({ options: [], suggested: null }); setPick("new"); matched.current = "\u0000"; } }} onDone={() => void rematch()} /></Fld>
        <Fld label="Type of work"><select className={input} value={mk.work} onChange={(e) => set({ work: e.target.value })}><option value="job_work">Job work</option><option value="new_roll">New roll</option></select></Fld>
        <Fld label="Sales manager"><select className={input} value={mgr} onChange={(e) => setMgr(e.target.value)}><option value="">Choose...</option>{managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Fld>
        <Fld label="PO number">{box("poNo")}</Fld>
        <Fld label="PO date">{box("poDate", "date")}</Fld>
        <Fld label="PO value with tax">{box("value")}</Fld>
        <Fld label="Challan number">{box("challanNo")}</Fld>
        <Fld label="Challan date">{box("challanDate", "date")}</Fld>
        <Fld label="Contact (name, phone, email)">{box("contact")}</Fld>
        <Fld label="Client GST no.">{box("gstNo")}</Fld>
        <Fld label="How it came"><select className={input} value={src} onChange={(e) => setSrc(e.target.value)}>{SOURCES.map((s) => <option key={s}>{s}</option>)}</select></Fld>
        <Fld label="Address">{box("address")}</Fld>
        <Fld label="Payment terms">{box("paymentTerms")}</Fld>
        {hasPo ? extra.map((c, i) => (
          <div key={i}>
            <input value={c.label} onChange={(e) => setExtra(extra.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))} placeholder="Field name" className="mb-1 w-full border-b border-dashed border-stone-300 bg-transparent px-0.5 text-[12px] font-semibold text-stone-700 focus:border-red-500 focus:outline-none" />
            <input value={c.value} onChange={(e) => setExtra(extra.map((x, k) => (k === i ? { ...x, value: e.target.value } : x)))} className={input} />
          </div>
        )) : null}
        <Fld label="What is it for (one line)" wide>{box("subject")}</Fld>
        {hasPo ? <div><button type="button" onClick={() => setExtra([...extra, { label: "", value: "" }])} className={dashed}>+ Add a field</button></div> : null}
      </div>

      {lines.length ? (
        <div className="overflow-x-auto rounded-xl border border-stone-300 bg-white">
          <table className="w-full min-w-[52rem] border-collapse">
            <thead><tr><th className={`${th} w-10 pl-4`}>Sr</th><th className={th}>Item</th><th className={`${th} w-36`}>Type of work</th><th className={`${th} w-44`}>Size (mm)</th><th className={`${th} w-20`}>Qty</th><th className={`${th} w-32`}>Rate</th><th className={`${th} w-10`} /></tr></thead>
            <tbody>
              {lines.map((l, i) => (
                <tr key={i} className="border-b border-stone-200 align-top">
                  <td className="py-3 pl-4 pr-2 text-[13.5px] font-semibold text-stone-600">{i + 1}</td>
                  <td className="px-2 py-2"><input aria-label="Item" value={l.roller} onChange={(e) => setL(i, { roller: e.target.value })} className={`${cell} font-semibold`} /><textarea aria-label="Description" rows={2} value={l.description} onChange={(e) => setL(i, { description: e.target.value })} className={`${cell} mt-1`} /></td>
                  <td className="px-2 py-2"><select aria-label="Type of work" value={l.work} onChange={(e) => setL(i, { work: e.target.value })} className={cell}><option value="">Choose...</option>{WORKS.map((w) => <option key={w}>{w}</option>)}</select></td>
                  <td className="px-2 py-2"><div className="flex items-center gap-1"><input aria-label="Diameter" placeholder="Dia" value={l.dia} onChange={(e) => setL(i, { dia: e.target.value })} className={cell} /><span className="text-stone-500">×</span><input aria-label="Face length" placeholder="Length" value={l.fl} onChange={(e) => setL(i, { fl: e.target.value })} className={cell} /></div></td>
                  <td className="px-2 py-2"><input aria-label="Quantity" inputMode="decimal" value={l.qty} onChange={(e) => setL(i, { qty: e.target.value })} className={cell} /></td>
                  <td className="px-2 py-2"><input aria-label="Rate" inputMode="decimal" value={l.rate} onChange={(e) => setL(i, { rate: e.target.value })} className={cell} /></td>
                  <td className="py-3 pr-2 text-center"><button type="button" aria-label="Remove this row" onClick={() => setLines(lines.filter((_, k) => k !== i))} className="text-[16px] font-bold leading-none text-stone-400 hover:text-red-700">×</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      <div><button type="button" onClick={() => setLines([...lines, blankLine()])} className={dashed}>+ Add an item</button></div>

      {err ? <div className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-800">{err}</div> : null}
      <button type="button" className={red} disabled={busy || reading || mk.company.trim().length < 3} onClick={start}>{busy ? "Starting..." : "Continue to the PI"}</button>
    </div>
  );
}
