"use client";
import { useEffect, useRef, useState } from "react";
import CompanyBox from "@/components/CompanyBox";
import { useArrowPick } from "@/components/useArrowPick";
import { useRouter } from "next/navigation";
import Link from "next/link";
import LinkedDocs from "@/components/LinkedDocs";
import NextSteps from "@/components/desk/NextSteps";
import { companyKey, type PiFields, type PiGuess, type PiLine, type PiLink, type PiLinkOptions, type PiOption, type PiPerson, type SameNo } from "@/lib/piTypes";

// the same look as the PO and challan upload pages
const input = "w-full rounded-md border border-stone-300 bg-white px-2.5 py-2 text-[14px] focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500";
const lab = "mb-1 block text-[12px] font-semibold text-stone-700";
const dashed = "rounded-md border border-dashed border-stone-400 px-3 py-1 text-[12.5px] font-semibold text-stone-700 hover:border-red-400 hover:text-red-700";
const red = "rounded-lg bg-red-600 px-6 py-2.5 text-[14px] font-semibold text-white hover:bg-red-700 disabled:opacity-50";
const plain = "rounded-lg border border-stone-300 bg-white px-4 py-2 text-[14px] font-semibold hover:border-red-400";
const SOURCES = ["Verbal (told to sales manager)", "Phone call", "WhatsApp", "Visit", "Email"];
// a box inside the PI sheet
const cell = "w-full rounded border border-stone-300 bg-white px-2 py-1.5 text-[13.5px] focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500";
const th = "border-b border-stone-300 bg-stone-50 px-2 py-2 text-left text-[11.5px] font-bold uppercase tracking-wide text-stone-600";
const WORK_NAME: Record<string, string> = { grinding: "Grinding", recoating: "Re-coating", repair: "Repair", new: "New roll" };
/** The totals follow the rows once a rate, quantity or tax is changed here (what the file says stays until then). */
function retotal(n: PiFields): PiFields {
  const basic = Math.round(n.lines.reduce((a, l) => a + (l.qty || 0) * (l.rate || 0), 0) * 100) / 100;
  if (!basic) return n;
  const gstAmount = Math.round((basic * (n.gstPct || 0)) / 100);
  return { ...n, basic, gstAmount, grand: Math.round(basic + gstAmount + (n.otherCharges ?? 0)) };
}
const KIND: Record<string, string> = { grinding: "Grinding", recoating: "Recoating", repair: "Repair" };
const blankLine = (): PiLine => ({ description: "", qty: 1, rate: 0, amount: 0, roller: "", coating: "", dia: null, fl: null, work: "", per: "Each", hsn: "" });
const blank = (start: PiLink | null): PiFields => ({
  path: "", name: "", piNo: "", date: "", reference: "", poRef: "", poDate: "", work: "job_work", kinds: "", unit: "",
  company: "", gstNo: "", address: "", city: "", state: "", ...(start?.prefill ?? {}), attn: "",
  currency: "INR", basic: null, taxType: "", interstate: false, gstPct: 18, gstAmount: null, otherCharges: null, grand: null,
  advancePct: null, advanceDue: null, received: null, receivedOn: "", mode: "", paymentTerms: "", deliveryTerms: "", remarks: "",
  bankName: "", bankAccount: "", bankIfsc: "", bankBranch: "", extra: [], lines: [blankLine()], people: [],
});
const fileUrl = (p: string) => `/api/file?p=${encodeURIComponent(p)}`;
const numIn = (v: string) => { const x = parseFloat(v); return Number.isFinite(x) ? x : null; };
const rs = (v: number | null) => (v == null ? "" : "Rs " + Math.round(v).toLocaleString("en-IN"));
/** What the file says wins; a box it leaves empty keeps what was typed or came from the enquiry. */
function merge(read: PiFields, typed: PiFields): PiFields {
  const out = { ...read } as unknown as Record<string, unknown>;
  for (const [k, v] of Object.entries(typed)) if (out[k] === "" || out[k] === null || out[k] === undefined) out[k] = v;
  const g = out as unknown as PiFields;
  g.lines = read.lines.length ? read.lines.map((l) => ({ ...blankLine(), ...l, per: l.per || "Each" })) : typed.lines;
  g.people = [...read.people, ...typed.people.filter((p) => (p.name || p.email) && !read.people.some((q) => (p.email && q.email === p.email) || (!p.email && q.name === p.name)))];
  g.extra = [...read.extra, ...typed.extra.filter((x) => x.label && !read.extra.some((y) => y.label === x.label))];
  return g;
}

interface Hit { id: number; company: string; d: string | null; subject: string | null }
function Fld({ label, children, wide }: { label: string; children: React.ReactNode; wide?: string }) {
  return <div className={wide}><label className={lab}>{label}</label>{children}</div>;
}
/** One line of the PI sheet: the name on the left, the box on the right. */
function SheetRow({ label, children, strong, wide }: { label: React.ReactNode; children: React.ReactNode; strong?: boolean; wide?: boolean }) {
  return <div className={`grid ${wide ? "grid-cols-[7.5rem_1fr]" : "grid-cols-[1fr_12rem]"} items-center gap-3 border-t border-stone-200 px-4 py-1.5 first:border-t-0 ${strong ? "bg-stone-50" : ""}`}><div className={`text-[13px] ${strong ? "font-bold text-stone-900" : "font-semibold text-stone-700"}`}>{label}</div><div>{children}</div></div>;
}
type TextKey = "poRef" | "city" | "state" | "attn" | "currency" | "paymentTerms" | "deliveryTerms" | "remarks";
type NumKey = "basic" | "gstAmount" | "otherCharges" | "grand" | "advancePct" | "advanceDue" | "received";

/** Upload a PI: the file fills every box, the app suggests the enquiry, quotation and PO it belongs to, and nothing is saved until Save. */
export default function PiStart({ managers, start }: { managers: { id: number; name: string }[]; start: PiLink | null }) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null), [over, setOver] = useState(false), [thumb, setThumb] = useState("");
  const [busy, setBusy] = useState(false), [reading, setReading] = useState(false), [err, setErr] = useState("");
  const [g, setG] = useState<PiFields>(() => blank(start));
  const [warnings, setWarnings] = useState<string[]>([]), [clash, setClash] = useState<PiGuess["clash"]>(null), [sameNo, setSameNo] = useState<SameNo[]>([]);
  const [options, setOptions] = useState<PiOption[]>([]);
  const [pick, setPick] = useState<number | "new" | null>(start?.enquiryId ?? null);
  const [link, setLink] = useState<PiLink | null>(start);
  const [quoteId, setQuoteId] = useState<number | null>(start?.quotes[0]?.id ?? null), [poId, setPoId] = useState<number | null>(start && start.pos.length === 1 ? start.pos[0].id : null);
  const [choosing, setChoosing] = useState(false), [q, setQ] = useState(""), [hits, setHits] = useState<Hit[]>([]);
  const [mgr, setMgr] = useState(""), [src, setSrc] = useState(SOURCES[0]), [again, setAgain] = useState(false);
  const [done, setDone] = useState<{ enquiryId: number; piId: number; created: boolean; contacts: number } | null>(null);

  // the enquiry in hand: its papers, and its client details into the empty boxes
  useEffect(() => {
    if (typeof pick !== "number") { setLink(null); setQuoteId(null); setPoId(null); return; }
    let alive = true;
    void (async () => {
      const l: PiLink | null = start && start.enquiryId === pick ? start : ((await (await fetch(`/api/pi-upload?enquiry=${pick}`)).json()).link as PiLink | null);
      if (!alive || !l) return;
      setLink(l);
      const o = options.find((x) => x.enquiryId === pick);
      setQuoteId(l.quotes.find((x) => x.id === o?.quoteId)?.id ?? l.quotes[0]?.id ?? null);
      setG((x) => {
        const next = { ...x };
        for (const k of ["company", "address", "city", "state", "gstNo"] as const) if (!x[k]) next[k] = l.prefill[k];
        return next;
      });
    })().catch(() => undefined);
    return () => { alive = false; };
  }, [pick, options]);
  // the PO the PI names, else the only one
  useEffect(() => {
    if (!link) return;
    const named = g.poRef.trim() ? link.pos.find((p) => p.no.toLowerCase() === g.poRef.trim().toLowerCase()) : undefined;
    setPoId(named?.id ?? (link.pos.length === 1 ? link.pos[0].id : null));
  }, [link, g.poRef]);

  const set = (patch: Partial<PiFields>) => setG((x) => ({ ...x, ...patch }));
  const setL = (k: number, patch: Partial<PiLine>) => setG((x) => {
    const next = { ...x, lines: x.lines.map((l, i) => { if (i !== k) return l; const n = { ...l, ...patch }; if ("qty" in patch || "rate" in patch) n.amount = (n.qty || 0) * (n.rate || 0); return n; }) };
    return "qty" in patch || "rate" in patch ? retotal(next) : next;
  });
  const removeL = (k: number) => setG((x) => retotal({ ...x, lines: x.lines.filter((_, i) => i !== k) }));
  const setTax = (patch: Partial<PiFields>) => setG((x) => retotal({ ...x, ...patch }));
  const setP = (k: number, patch: Partial<PiPerson>) => setG((x) => ({ ...x, people: x.people.map((p, i) => (i === k ? { ...p, ...patch } : p)) }));
  const setC = (k: number, patch: Partial<{ label: string; value: string }>) => setG((x) => ({ ...x, extra: x.extra.map((p, i) => (i === k ? { ...p, ...patch } : p)) }));

  const choose = async (f: File | null) => {
    setFile(f); setErr(""); setAgain(false); setThumb(f && /^image\//.test(f.type) ? URL.createObjectURL(f) : "");
    if (!f) return;
    setReading(true);
    try {
      const fd = new FormData(); fd.append("file", f);
      const j = await (await fetch("/api/pi-upload", { method: "POST", body: fd })).json();
      if (j.error) throw new Error(j.error);
      const { warnings: w, clash: c, sameNo: s, textLen: _t, readBy: _r, ...read } = j.guess as PiGuess;
      void _t; void _r;
      // a second file starts clean: nothing from the first one is carried over
      setG((typed) => { const m = merge(read, typed.path ? blank(start) : typed); if (!m.lines.length) m.lines = [blankLine()]; return m; });
      setWarnings(w); setClash(c); setSameNo(s);
      const mr = j.match as PiLinkOptions;
      setOptions(mr.options); setChoosing(false);
      setPick(start ? start.enquiryId : mr.suggested ?? "new");
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not read the file."); }
    setReading(false);
  };
  const checkNumber = async () => {
    const j = await (await fetch(`/api/pi-upload?number=${encodeURIComponent(g.piNo)}`)).json();
    setSameNo(j.sameNo ?? []);
  };
  const search = async (v: string) => {
    setQ(v); if (v.trim().length < 2) { setHits([]); return; }
    const j = await (await fetch(`/api/enquiry-search?q=${encodeURIComponent(v.trim())}`)).json(); setHits(j.rows ?? []);
  };
  const take = (v: number | "new") => { setPick(v); setChoosing(false); setQ(""); setHits([]); setAgain(false); };
  const nav = useArrowPick(hits.length, (i) => take(hits[i].id), q);

  // "already has this number": this company's own PI is the same PI; another company's is only worth saying
  const mine = sameNo.filter((s) => (link ? s.clientId === link.clientId : !!g.company && companyKey(s.company) === companyKey(g.company)));
  const others = sameNo.filter((s) => !mine.includes(s));
  const balance = g.grand == null ? null : g.grand - (g.received ?? 0);

  const save = async () => {
    if (!g.path) { setErr("Choose the PI file first."); return; }
    if (!pick) { setErr("Say what this PI is for: pick one at the top."); setChoosing(true); return; }
    setErr(""); setBusy(true);
    try {
      const kinds = [...new Set(g.lines.map((l) => KIND[l.work]).filter(Boolean))].join(" + ") || g.kinds;
      // a roller typed here by hand has no printed text: it is put together from its boxes
      const lines = g.lines.map((l) => (l.description.trim() ? l : { ...l, description: [l.roller, WORK_NAME[l.work], l.dia && l.fl ? `Size ${l.dia} X ${l.fl}mm` : ""].filter(Boolean).join(" ") }));
      const j = await (await fetch("/api/pi-upload", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...g, lines, kinds, action: "save", enquiryId: typeof pick === "number" ? pick : null, quoteId, poId, managerId: mgr ? +mgr : null, source: src, allowDuplicate: mine.length > 0 && again }) })).json();
      if (j.error) throw new Error(j.error);
      setDone(j); window.scrollTo({ top: 0 }); router.refresh();
    } catch (e) { setErr(e instanceof Error ? e.message : "Could not save."); }
    setBusy(false);
  };

  if (done) return (
    <div className="mx-auto max-w-5xl rounded-2xl border border-emerald-300 bg-emerald-50 p-5 text-emerald-950">
      <div className="text-[17px] font-semibold">PI {g.piNo} saved for {g.company}.{done.created ? " A new enquiry was made from it." : ""}</div>
      {done.contacts ? <div className="mt-1 text-[14px]">{done.contacts} contact(s) saved.</div> : null}
      <div className="mt-3 flex flex-wrap gap-2">
        <Link href={`/pi/${done.piId}`} className={red}>Open the PI</Link>
        <a href={fileUrl(g.path) + "&dl=1"} download className={plain}>Download PI</a>
        <Link href={`/pi/${done.piId}?draft=1#mail`} className={plain}>Draft mail to client</Link>
        <Link href={`/enquiries/${done.enquiryId}`} className={plain}>Enquiry</Link>
        <Link href="/desk/pi" className={plain}>All PIs</Link>
      </div>
      <NextSteps enquiryId={done.enquiryId} created={done.created} challan={link?.linked.challans[0]?.no ?? null} quotation={link?.quotes[0]?.label ?? null} pi={g.piNo} piId={done.piId} po={link?.pos[0]?.label ?? null} />
    </div>
  );

  const text = (k: TextKey) => <input value={g[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<PiFields>)} className={input} />;
  const date = (k: "poDate") => <input type="date" value={g[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<PiFields>)} className={input} />;
  const num = (k: NumKey) => <input type="number" step="any" inputMode="decimal" value={g[k] ?? ""} onChange={(e) => set({ [k]: numIn(e.target.value) } as Partial<PiFields>)} className={input} />;
  const ln = (k: number, f: "dia" | "fl" | "qty" | "rate", hint: string, right?: boolean) => <input type="number" step="any" inputMode="decimal" aria-label={hint} placeholder={f === "dia" ? "Dia" : f === "fl" ? "Length" : ""} value={(f === "qty" || f === "rate" ? g.lines[k][f] || "" : g.lines[k][f] ?? "")} onChange={(e) => setL(k, { [f]: f === "qty" || f === "rate" ? numIn(e.target.value) ?? 0 : numIn(e.target.value) } as Partial<PiLine>)} className={`${cell} ${right ? "text-right" : ""}`} />;
  const money = (k: NumKey, label: string) => <input type="number" step="any" inputMode="decimal" aria-label={label} value={g[k] ?? ""} onChange={(e) => set({ [k]: numIn(e.target.value) } as Partial<PiFields>)} className={`${cell} text-right`} />;
  const head = (k: "company" | "address" | "piNo" | "reference" | "bankName" | "bankAccount" | "bankIfsc" | "bankBranch", label: string) => <input aria-label={label} value={g[k]} onChange={(e) => set({ [k]: e.target.value } as Partial<PiFields>)} onBlur={k === "piNo" ? () => void checkNumber() : undefined} className={cell} />;
  const hasHsn = g.lines.some((l) => l.hsn);
  const pieces = g.lines.reduce((a, l) => a + (l.roller || l.description ? l.qty || 0 : 0), 0);
  const option = typeof pick === "number" ? options.find((o) => o.enquiryId === pick) : undefined;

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
            <div className="text-[17px] font-semibold text-stone-900">Choose the PI file</div>
            <div className="mt-1 text-[13px] text-stone-600">or drop it here (PDF or photo)</div>
          </>
        )}
      </div>

      {g.path && !reading ? (
        <div className="!mt-3 flex flex-wrap justify-center gap-3">
          <a href={fileUrl(g.path) + "&dl=1"} download className={plain}>Download PI</a>
          <a href={fileUrl(g.path)} target="_blank" rel="noreferrer" className={plain}>View it</a>
        </div>
      ) : null}

      {reading ? <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-[14px] text-sky-950">Reading the PI...</div> : null}
      {warnings.length ? <div className="!mt-4 rounded-xl border border-amber-400 bg-amber-50 px-4 py-3 text-[14px] text-amber-950"><ul className="ml-4 list-disc">{warnings.map((w) => <li key={w}>{w}</li>)}</ul></div> : null}
      {clash ? <div className="!mt-4 rounded-xl border border-amber-400 bg-amber-50 px-4 py-3 text-[14px] text-amber-950"><b>{g.piNo}</b> matches the quotation number of <b>{clash.company}</b>. Check the PI number.</div> : null}
      {others.length ? <div className="!mt-4 rounded-xl border border-amber-400 bg-amber-50 px-4 py-3 text-[14px] text-amber-950">PI number <b>{g.piNo}</b> is also on the PI of {others.map((s, i) => <span key={s.id}>{i ? ", " : ""}<b>{s.company}</b> (<a href={`/pi/${s.id}`} target="_blank" rel="noreferrer" className="underline">open</a>)</span>)}. This one is saved separately, with the same number.</div> : null}
      {mine.length ? <div className="!mt-4 rounded-xl border border-red-300 bg-red-50 px-4 py-3 text-[14px] text-red-900"><b>{mine[0].company}</b> already has PI <b>{g.piNo}</b> (<a href={`/pi/${mine[0].id}`} target="_blank" rel="noreferrer" className="underline">open</a>).
        <label className="mt-2 flex items-center gap-2 font-semibold"><input type="checkbox" checked={again} onChange={(e) => setAgain(e.target.checked)} /> Save this as its revised version</label></div> : null}

      {links()}

      {/* the PI, laid out like the paper: who it is for, the rollers, then the totals */}
      <div className="overflow-hidden rounded-xl border-2 border-stone-300 bg-white">
        <div className="border-b border-stone-300 bg-stone-100 px-4 py-2 text-center text-[13px] font-bold uppercase tracking-widest text-stone-800">Proforma invoice</div>
        <div className="grid border-b border-stone-300 md:grid-cols-2">
          <div className="md:border-r md:border-stone-300">
            <SheetRow wide label="Company"><CompanyBox label="Company" value={g.company} onChange={(v) => set({ company: v })} className={cell} /></SheetRow>
            <SheetRow wide label="Address">{head("address", "Address")}</SheetRow>
            <SheetRow wide label="Client GST no."><input aria-label="Client GST no." value={g.gstNo} onChange={(e) => set({ gstNo: e.target.value.toUpperCase() })} className={cell} /></SheetRow>
          </div>
          <div className="border-t border-stone-300 md:border-t-0">
            <SheetRow wide label="PI number">{head("piNo", "PI number")}</SheetRow>
            <SheetRow wide label="Date"><input type="date" aria-label="PI date" value={g.date} onChange={(e) => set({ date: e.target.value })} className={cell} /></SheetRow>
            <SheetRow wide label="Ref.">{head("reference", "Reference")}</SheetRow>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[54rem] border-collapse">
            <thead><tr>
              <th className={`${th} w-10 pl-4`}>Sr</th><th className={th}>Roller</th><th className={`${th} w-36`}>Type of work</th><th className={`${th} w-48`}>Size (mm)</th>{hasHsn ? <th className={`${th} w-24`}>HSN</th> : null}
              <th className={`${th} w-20 text-right`}>Qty</th><th className={`${th} w-32 text-right`}>Rate</th><th className={`${th} w-32 text-right`}>Amount</th><th className={`${th} w-10`} />
            </tr></thead>
            <tbody>
              {g.lines.map((l, i) => (
                <tr key={i} className="border-b border-stone-200 align-top">
                  <td className="py-3 pl-4 pr-2 text-[13.5px] font-semibold text-stone-600">{i + 1}</td>
                  <td className="px-2 py-2"><input aria-label="Roller" title={l.description} value={l.roller} onChange={(e) => setL(i, { roller: e.target.value })} className={`${cell} font-semibold`} />
                    {l.work === "recoating" || l.coating ? <input aria-label="Rubber / coating" placeholder="Rubber / coating" value={l.coating} onChange={(e) => setL(i, { coating: e.target.value })} className={`${cell} mt-1`} /> : null}</td>
                  <td className="px-2 py-2"><select aria-label="Type of work" value={l.work} onChange={(e) => setL(i, { work: e.target.value as PiLine["work"] })} className={cell}><option value="">Choose...</option>{Object.entries(WORK_NAME).map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></td>
                  <td className="px-2 py-2"><div className="flex items-center gap-1">{ln(i, "dia", "Diameter")}<span className="text-stone-500">×</span>{ln(i, "fl", "Face length")}</div></td>
                  {hasHsn ? <td className="px-2 py-2"><input aria-label="HSN" value={l.hsn ?? ""} onChange={(e) => setL(i, { hsn: e.target.value })} className={cell} /></td> : null}
                  <td className="px-2 py-2">{ln(i, "qty", "Quantity", true)}</td>
                  <td className="px-2 py-2">{ln(i, "rate", "Rate", true)}</td>
                  <td className="px-2 py-3 text-right text-[14px] font-semibold tabular-nums text-stone-900">{Math.round(l.amount || l.qty * l.rate).toLocaleString("en-IN")}</td>
                  <td className="py-3 pr-2 text-center">{g.lines.length > 1 ? <button type="button" aria-label="Remove roller" title="Remove this roller" onClick={() => removeL(i)} className="text-[16px] font-bold leading-none text-stone-400 hover:text-red-700">×</button> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-b border-stone-300 px-4 py-2">
          <button type="button" onClick={() => set({ lines: [...g.lines, blankLine()] })} className={dashed}>+ Add a roller</button>
          <span className="text-[13px] font-semibold text-stone-700">Total rollers: {pieces}</span>
        </div>

        <div className="grid md:grid-cols-2">
          <div className="order-2 self-start md:order-1">
            <div className="border-t border-stone-200 px-4 py-2 text-[12px] font-bold uppercase tracking-wide text-stone-600 md:border-t-0">Bank details</div>
            <SheetRow wide label="Bank name">{head("bankName", "Bank name")}</SheetRow>
            <SheetRow wide label="Account no.">{head("bankAccount", "Account no.")}</SheetRow>
            <SheetRow wide label="IFSC code">{head("bankIfsc", "IFSC code")}</SheetRow>
            <SheetRow wide label="Branch">{head("bankBranch", "Branch")}</SheetRow>
          </div>
          <div className="order-1 md:order-2 md:border-l md:border-stone-300">
            <SheetRow label="Amount (before tax)">{money("basic", "Amount before tax")}</SheetRow>
            <SheetRow label={<span className="flex items-center gap-2"><select aria-label="Tax type" value={g.taxType} onChange={(e) => set({ taxType: e.target.value as PiFields["taxType"] })} className={`${cell} !w-32`}><option value="">Tax</option><option>IGST</option><option>CGST+SGST</option></select><input type="number" step="any" aria-label="Tax percent" value={g.gstPct} onChange={(e) => setTax({ gstPct: numIn(e.target.value) ?? 0 })} className={`${cell} !w-16 text-right`} />%</span>}>{money("gstAmount", "Tax amount")}</SheetRow>
            <SheetRow label="Other charges"><input type="number" step="any" aria-label="Other charges" value={g.otherCharges ?? ""} onChange={(e) => setTax({ otherCharges: numIn(e.target.value) })} className={`${cell} text-right`} /></SheetRow>
            <SheetRow label="Total with tax" strong>{money("grand", "Total with tax")}</SheetRow>
            <SheetRow label="Payment received">{money("received", "Payment received")}</SheetRow>
            <SheetRow label="Received on"><input type="date" aria-label="Received on" value={g.receivedOn} onChange={(e) => set({ receivedOn: e.target.value })} className={cell} /></SheetRow>
            <SheetRow label="Payment mode"><input list="pi-modes" aria-label="Payment mode" value={g.mode} onChange={(e) => set({ mode: e.target.value })} className={cell} /><datalist id="pi-modes">{["NEFT / RTGS", "Cheque", "UPI", "Cash"].map((m) => <option key={m} value={m} />)}</datalist></SheetRow>
            <SheetRow label="Balance payment" strong><div className="px-2 py-1.5 text-right text-[15px] font-bold tabular-nums text-stone-900">{rs(balance) || "—"}</div></SheetRow>
          </div>
        </div>
      </div>

      {/* the other details */}
      <div className="grid items-start gap-x-8 gap-y-6 px-4 md:grid-cols-3">
        <div className="space-y-6">
          <Fld label="Client PO no.">{text("poRef")}</Fld>
          <Fld label="PO date">{date("poDate")}</Fld>
          <Fld label="Type of work"><select value={g.work} onChange={(e) => set({ work: e.target.value as PiFields["work"] })} className={input}><option value="job_work">Job work</option><option value="new_roll">New roll</option></select></Fld>
          <Fld label="Our unit"><select value={g.unit} onChange={(e) => set({ unit: e.target.value as PiFields["unit"] })} className={input}><option value="">Choose...</option><option>Ghaziabad</option><option>Ahmedabad</option></select></Fld>
          <Fld label="Currency">{text("currency")}</Fld>
        </div>
        <div className="space-y-6">
          <Fld label="City">{text("city")}</Fld>
          <Fld label="State">{text("state")}</Fld>
          <Fld label="Contact person (Attn)">{text("attn")}</Fld>
          <Fld label="Sales manager"><select value={mgr} onChange={(e) => setMgr(e.target.value)} className={input}><option value="">Choose...</option>{managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></Fld>
          {pick === "new" ? <Fld label="How the order came"><select value={src} onChange={(e) => setSrc(e.target.value)} className={input}>{SOURCES.map((s) => <option key={s}>{s}</option>)}</select></Fld> : null}
        </div>
        <div className="space-y-6">
          <Fld label="Advance asked %">{num("advancePct")}</Fld>
          <Fld label="Advance asked (Rs)"><input type="number" step="any" inputMode="decimal" value={g.advanceDue ?? ""} placeholder={g.advancePct && g.grand ? `${g.advancePct}% is ${rs((g.grand * g.advancePct) / 100)}` : ""} onChange={(e) => set({ advanceDue: numIn(e.target.value) })} className={input} /></Fld>
          <Fld label="Payment terms">{text("paymentTerms")}</Fld>
          <Fld label="Delivery terms">{text("deliveryTerms")}</Fld>
        </div>
      </div>

      <div className="grid items-start gap-x-8 gap-y-6 px-4 md:grid-cols-3">
        {g.extra.map((c, i) => (
          <div key={i}>
            <div className="mb-1 flex items-center gap-2">
              <input value={c.label} onChange={(e) => setC(i, { label: e.target.value })} placeholder="Field name" className="min-w-0 flex-1 border-b border-dashed border-stone-300 bg-transparent px-0.5 py-0.5 text-[12px] font-semibold text-stone-700 focus:border-red-500 focus:outline-none" />
              <button type="button" onClick={() => set({ extra: g.extra.filter((_, k) => k !== i) })} className="text-[12px] font-semibold text-red-700 underline">Remove</button>
            </div>
            <input value={c.value} onChange={(e) => setC(i, { value: e.target.value })} className={input} />
          </div>
        ))}
        <Fld label="Remarks" wide="md:col-span-3">{text("remarks")}</Fld>
        <div><button type="button" onClick={() => set({ extra: [...g.extra, { label: "", value: "" }] })} className="rounded-md border border-dashed border-stone-400 px-4 py-2 text-[13px] font-semibold text-stone-700 hover:border-red-400 hover:text-red-700">+ Add a field</button></div>
      </div>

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
        <button type="button" disabled={busy || reading || (mine.length > 0 && !again)} onClick={save} className={red}>{busy ? "Saving..." : "Save PI"}</button>
        {g.path ? <a href={fileUrl(g.path) + "&dl=1"} download className={plain}>Download PI</a> : null}
        <a href={start ? `/enquiries/${start.enquiryId}` : "/desk/pi"} className="text-[13px] font-semibold text-stone-600 underline hover:text-red-700">Cancel</a>
      </div>
    </div>
  );

  /** What the PI is linked to: the enquiry (suggested by the app, changeable), its quotation and PO. */
  function links() {
    if (reading) return null;
    return (
      <div className="!mt-4 rounded-2xl border border-stone-300 bg-white p-4">
        <div className="text-[12px] font-bold uppercase tracking-wide text-stone-600">This PI is for</div>
        {pick ? (
          <div className="mt-1 flex flex-wrap items-start gap-3">
            <div className="min-w-0 flex-1">
              {pick === "new" ? <><div className="text-[16px] font-semibold text-stone-900">A new transaction</div><div className="mt-1 text-[13px] text-stone-700">A new transaction (with its enquiry) is made from this PI. After you press Save, the next screen lets you add its challan, PO, quotation or any other file.</div></> : link ? <>
                <div className="text-[16px] font-semibold text-stone-900">{link.company}</div>
                <div className="text-[13px] text-stone-700">{link.label}</div>
                {option?.why ? <div className="mt-1 text-[12.5px] text-emerald-900">Matched: {option.why}</div> : null}
                {option?.otherCompany && companyKey(link.company) !== companyKey(g.company) ? <div className="mt-1 text-[12.5px] font-semibold text-amber-900">This is a different company from the one on the PI. Check.</div> : null}
              </> : <div className="text-[14px] text-stone-600">Loading...</div>}
            </div>
            {!start ? <button type="button" onClick={() => setChoosing((v) => !v)} className="rounded-md border border-stone-300 px-3 py-1.5 text-[13px] font-semibold hover:border-red-400">Change</button> : null}
          </div>
        ) : <div className="mt-1 text-[14px] text-stone-700">Choose the file and it is found, or search below.</div>}
        {link && typeof pick === "number" ? <>
          <LinkedDocs l={link.linked} className="!mt-3" />
          <div className="mt-3 grid gap-x-8 gap-y-3 md:grid-cols-3">
            <Fld label="Link to quotation"><select value={quoteId ?? ""} onChange={(e) => setQuoteId(e.target.value ? +e.target.value : null)} className={input}><option value="">{link.quotes.length ? "None" : "No quotation in the app"}</option>{link.quotes.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></Fld>
            <Fld label="Link to PO"><select value={poId ?? ""} onChange={(e) => setPoId(e.target.value ? +e.target.value : null)} className={input}><option value="">{link.pos.length ? "None" : "No PO in the app"}</option>{link.pos.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</select></Fld>
          </div>
        </> : null}
        {!start && (choosing || !pick) ? (
          <div className="mt-3 space-y-2 border-t border-stone-200 pt-3">
            {options.map((m) => (
              <button type="button" key={m.enquiryId} onClick={() => take(m.enquiryId)} className="block w-full rounded-lg border border-stone-300 px-3 py-2 text-left text-[13.5px] hover:border-red-400">
                <b>{m.company}</b> · {m.label} <span className="text-stone-600">{m.date}</span>{m.why ? <div className="text-[12px] text-stone-600">{m.why}</div> : null}
              </button>
            ))}
            <input value={q} onChange={(e) => void search(e.target.value)} onKeyDown={nav.onKeyDown} placeholder="Search a company..." className={input} />
            {hits.map((h, i) => <button type="button" key={h.id} onClick={() => take(h.id)} data-pick={i === nav.sel ? "on" : undefined} onMouseEnter={() => nav.setSel(i)} className={`${i === nav.sel ? "border-red-500 bg-red-50" : "border-stone-200"} block w-full rounded-lg border px-3 py-1.5 text-left text-[13px] hover:border-red-400`}><b>{h.company}</b> <span className="text-stone-600">{h.d} · {h.subject}</span></button>)}
            <button type="button" onClick={() => take("new")} className={dashed}>+ New enquiry</button>
          </div>
        ) : null}
      </div>
    );
  }
}
