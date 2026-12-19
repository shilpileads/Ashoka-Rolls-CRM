"use client";
import { useRef, useState } from "react";
import Link from "next/link";
import { savePiDocAction } from "@/lib/orderActions";
import { amountOf, payRows } from "@/lib/amount";
import type { PiBlock, PiDocState, PiLineDoc } from "@/lib/piDoc";

const FIELD = "w-full border-b border-dashed border-stone-300 bg-transparent px-0.5 py-0.5 text-[13px] text-stone-900 outline-none focus:border-red-500";
const SMALL = "rounded-md border border-stone-300 bg-white px-2 py-1 text-[12.5px]";
const RED = "#b5121b", GREEN = "#1f9d55";
const num = (v: string) => { const x = parseFloat(String(v).replace(/,/g, "")); return Number.isFinite(x) ? x : 0; };
const money = (v: number, cur: string) => (cur === "INR" ? v.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

interface Msg { role: "user" | "assistant"; text: string }
export interface PiUnit { id: number; name: string; gst_no: string | null; address: string | null }

/**
 * A proforma invoice laid out exactly like the original: emblem and name on top, the boxed "M/s." block with P.I. No., Dated and Challan No./Date,
 * the lines, the bank details with the totals, the note, and the red and green footer. Every box can be typed over, lines and text can be added anywhere,
 * and "Edit with AI" changes it from what you say. Save keeps it; Save and download opens the PDF.
 */
export default function PiDoc({ initial, enquiryId, editId, reviseOf, units, clientState, unitStates, title, err, sentWarn }: {
  initial: PiDocState; enquiryId: number; editId?: number | null; reviseOf?: number | null; units: PiUnit[]; clientState?: string | null; unitStates?: Record<number, string | null>; title: string; err?: string; sentWarn?: boolean;
}) {
  const [d, setD] = useState<PiDocState>(initial);
  const [localErr, setLocalErr] = useState("");
  const set = (p: Partial<PiDocState>) => setD((x) => ({ ...x, ...p }));
  const nextKey = useRef(Math.max(100, ...initial.lines.map((l) => l.key)) + 1);
  const nextBlock = useRef(Math.max(100, ...initial.blocks.map((b) => b.id)) + 1);
  const setLine = (key: number, p: Partial<PiLineDoc>) => setD((x) => ({ ...x, lines: x.lines.map((l) => (l.key === key ? { ...l, ...p } : l)) }));
  const addLine = (kind: "item" | "text", after?: number) => setD((x) => {
    const nl: PiLineDoc = { key: nextKey.current++, kind, desc: "", qty: kind === "item" ? "1" : "", rate: "", per: "Each" };
    const i = after == null ? x.lines.length : x.lines.findIndex((l) => l.key === after) + 1;
    return { ...x, lines: [...x.lines.slice(0, i), nl, ...x.lines.slice(i)] };
  });
  const delLine = (key: number) => setD((x) => ({ ...x, lines: x.lines.filter((l) => l.key !== key) }));
  const addBlock = (at: PiBlock["at"]) => setD((x) => ({ ...x, blocks: [...x.blocks, { id: nextBlock.current++, at, text: "" }] }));
  const setBlock = (id: number, text: string) => setD((x) => ({ ...x, blocks: x.blocks.map((b) => (b.id === id ? { ...b, text } : b)) }));
  const delBlock = (id: number) => setD((x) => ({ ...x, blocks: x.blocks.filter((b) => b.id !== id) }));
  const blocksAt = (at: PiBlock["at"]) => (
    <>
      {d.blocks.filter((b) => b.at === at).map((b) => (
        <div key={b.id} className="my-1.5 flex items-start gap-2">
          <textarea value={b.text} rows={2} onChange={(e) => setBlock(b.id, e.target.value)} placeholder="Type anything here..." className={`${FIELD} resize-y border border-dashed p-1.5`} />
          <button type="button" onClick={() => delBlock(b.id)} className="pt-1 text-[12px] font-semibold text-red-700 underline">Remove</button>
        </div>
      ))}
      <button type="button" onClick={() => addBlock(at)} className="text-[12px] font-semibold text-sky-800 underline">+ Add text here</button>
    </>
  );

  // totals, as they will print
  const basic = d.lines.filter((l) => l.kind === "item").reduce((a, l) => a + num(l.qty) * num(l.rate), 0);
  const exp = d.currency !== "INR";
  const gstPct = exp ? 0 : num(d.gstPct);
  const gst = basic * gstPct / 100;
  const grand = basic + gst, adv = amountOf(d.advanceDue, grand), got = amountOf(d.advanceReceived, grand);
  const unit = units.find((u) => u.id === d.unitId) ?? units[0];
  const unitAddr = unit && unit.address && !/ghaziabad/i.test(unit.address) ? unit.address : "Plot No. 11, Site-2, Industrial Area, Mohan Nagar, Ghaziabad-201007 (UP)";

  // edit with AI
  const [chatOpen, setChatOpen] = useState(false);
  const [chat, setChat] = useState<Msg[]>([]);
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const ask = async () => {
    const text = said.trim(); if (text.length < 2 || busy) return;
    const before = chat; setChat([...before, { role: "user", text }]); setSaid(""); setBusy(true);
    try {
      const r = await fetch("/api/pi-edit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ form: d, instruction: text, history: before.slice(-8) }) });
      const j = await r.json();
      if (!r.ok || j.error) { setChat((c) => [...c, { role: "assistant", text: j.error ?? "I could not do that. Say it again in a few more words." }]); }
      else {
        const f = j.form as PiDocState;
        let k = nextKey.current, b = nextBlock.current;
        const lines = (Array.isArray(f.lines) ? f.lines : d.lines).map((l) => ({ kind: l.kind === "text" ? "text" as const : "item" as const, desc: String(l.desc ?? ""), qty: String(l.qty ?? ""), rate: String(l.rate ?? ""), per: String(l.per ?? "Each"), key: k++ }));
        const blocks = (Array.isArray(f.blocks) ? f.blocks : d.blocks).map((x) => ({ id: b++, at: (["top", "table", "bank", "end"].includes(x.at) ? x.at : "end") as PiBlock["at"], text: String(x.text ?? "") }));
        nextKey.current = k; nextBlock.current = b;
        setD({ ...d, ...f, unitId: d.unitId, lines, blocks });
        setChat((c) => [...c, { role: "assistant", text: String(j.reply || j.summary || "Done.") }]);
      }
    } catch { setChat((c) => [...c, { role: "assistant", text: "I could not reach the AI just now. Press send again in a moment." }]); }
    setBusy(false);
  };

  const cell = "border border-stone-700 p-1.5 align-top";
  const head = "border border-stone-700 px-2 py-1.5 text-[12px] font-bold";
  let n = 0;
  return (
    <div className={chatOpen ? "pr-[26rem]" : ""}>
      <form action={savePiDocAction} onSubmit={(e) => { const msg = !d.piNo.trim() ? "Type the PI number." : !/^\d{4}-\d{2}-\d{2}$/.test(d.date) ? "Pick the PI date." : !d.lines.some((l) => l.kind === "item" && l.desc.trim()) ? "Add at least one line with a description." : ""; if (msg) { e.preventDefault(); setLocalErr(msg); window.scrollTo({ top: 0, behavior: "smooth" }); } else setLocalErr(""); }}>
        <input type="hidden" name="enquiry_id" value={enquiryId} />
        {editId ? <input type="hidden" name="edit_id" value={editId} /> : null}
        {reviseOf ? <input type="hidden" name="revise_of" value={reviseOf} /> : null}
        <input type="hidden" name="doc" value={JSON.stringify(d)} />

        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h1 className="mr-auto text-2xl font-semibold tracking-tight text-stone-900">{title}</h1>
          <button type="button" onClick={() => setChatOpen((v) => !v)} className="rounded-lg border border-sky-400 bg-sky-50 px-3.5 py-1.5 text-[13px] font-semibold text-sky-900 hover:bg-sky-100">✦ Edit with AI</button>
          <button className="rounded-lg border border-stone-300 bg-white px-4 py-1.5 text-[13px] font-semibold hover:border-red-400">Save</button>
          <button name="then" value="pdf" className="rounded-lg bg-red-600 px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-red-700">Save and download PDF</button>
        </div>
        {err || localErr ? <div className="mb-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[13px] font-medium text-red-800">{localErr || err}</div> : null}
        {sentWarn ? <div className="mb-3 rounded-lg border border-amber-400 bg-amber-50 px-3 py-2 text-[13px] text-amber-950">This PI was already sent. Saving here changes that same PI. To keep the sent one as it was, go back and press <b>Revise</b> instead.</div> : null}

        {/* what does not print: the settings of the document */}
        <div className="mb-3 flex flex-wrap items-end gap-3 rounded-xl border border-stone-300 bg-white px-4 py-3 text-[12px] text-stone-600">
          <label>From unit<br /><select value={d.unitId ?? ""} onChange={(e) => { const unitId = e.target.value ? +e.target.value : null; const ours = unitId ? unitStates?.[unitId] : null; set({ unitId, ...(clientState && ours ? { tax: ours === clientState ? "CGST+SGST" as const : "IGST" as const } : {}) }); }} className={SMALL}>{units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</select></label>
          <label>Currency<br /><select value={d.currency} onChange={(e) => set({ currency: e.target.value })} className={SMALL}><option>INR</option><option>USD</option><option>EUR</option><option>AED</option></select></label>
          <label>Tax<br /><select value={d.tax ?? "IGST"} onChange={(e) => set({ tax: e.target.value as "IGST" | "CGST+SGST" })} className={SMALL}><option value="IGST">IGST (another state)</option><option value="CGST+SGST">CGST + SGST (same state)</option></select></label>
          <span className="pb-1.5 text-[12px] text-stone-600">{clientState ? <>Client is in <b>{clientState}</b>{d.unitId && unitStates?.[d.unitId] ? <>, billed from <b>{unitStates[d.unitId]}</b></> : null}</> : <b className="text-amber-800">Client&apos;s state is not known: check the tax</b>}</span>
          <label>GST %<br /><input value={d.gstPct} onChange={(e) => set({ gstPct: e.target.value })} className={`${SMALL} w-20`} /></label>
          {reviseOf ? <label className="min-w-[18rem] flex-1">What changed (reason for the revision)<br /><input value={d.revisionNote} onChange={(e) => set({ revisionNote: e.target.value })} placeholder="e.g. quantity changed from 2 to 3" className={`${SMALL} w-full`} /></label> : null}
        </div>

        {/* money: asked and received */}
        <div className="mb-3 rounded-xl border border-stone-300 bg-white px-4 py-3 text-[12px] text-stone-600">
          <div className="mb-2 text-[13px] font-bold uppercase tracking-wide text-stone-800">Advance and payment</div>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <label>Advance asked (₹ or %)<br /><input value={d.advanceDue} onChange={(e) => set({ advanceDue: e.target.value })} placeholder="optional" className={`${SMALL} w-full`} /></label>
            <label>Amount received (₹ or %)<br /><input value={d.advanceReceived ?? ""} onChange={(e) => set({ advanceReceived: e.target.value })} placeholder="if money has come" className={`${SMALL} w-full`} /></label>
            <label>Received on<br /><input type="date" value={d.receivedOn || (got > 0 ? new Date().toLocaleDateString("en-CA") : "")} onChange={(e) => set({ receivedOn: e.target.value })} className={`${SMALL} w-full`} /></label>
            <label>Paid by<br /><select value={d.receivedBy ?? ""} onChange={(e) => set({ receivedBy: e.target.value })} className={`${SMALL} w-full`}><option value="">choose</option>{["NEFT", "RTGS", "IMPS", "UPI", "Cheque", "Cash", ...(d.receivedBy && !["NEFT", "RTGS", "IMPS", "UPI", "Cheque", "Cash"].includes(d.receivedBy) ? [d.receivedBy] : [])].map((x) => <option key={x}>{x}</option>)}</select></label>
            <label>Reference / UTR / cheque no.<br /><input value={d.receivedRef ?? ""} onChange={(e) => set({ receivedRef: e.target.value })} className={`${SMALL} w-full`} /></label>
          </div>
          <div className="mt-2 text-[13px] text-stone-800">Total with tax <b>{money(grand, d.currency)}</b>{payRows(grand, adv, got).map(([label, v]) => <span key={label}> · {label} <b>{money(v, d.currency)}</b></span>)}</div>
        </div>

        {/* the document, as the original */}
        <div className="mx-auto max-w-4xl border border-stone-400 bg-white px-8 pb-6 pt-6 text-stone-900 shadow-sm">
          <div className="relative flex items-start gap-5">
            <div className="h-[66px] w-[88px] shrink-0 overflow-hidden">{/* eslint-disable-next-line @next/next/no-img-element */}<img src="/logo.jpg" alt="" className="h-[66px] max-w-none" /></div>
            <div>
              <div className="font-serif text-[30px] font-bold leading-none" style={{ color: RED }}>Ashoka Rolls LLP</div>
              <div className="mt-2 font-serif text-[13px] text-stone-800">{unitAddr}</div>
              <div className="font-serif text-[13px] text-stone-800">E-Mail- marketing@ashokarolls.com, Website – www. ashokarolls.com</div>
            </div>
            <div className="absolute right-0 top-0 font-serif text-[11px]">GST No. {unit?.gst_no ?? ""}</div>
          </div>
          <div className="my-4 text-center font-serif text-[16px] font-bold">{exp ? "Proforma Invoice" : "Pro-Forma Invoice"}</div>
          <div className="mb-2">{blocksAt("top")}</div>

          <div className="grid border border-stone-700 md:grid-cols-[1fr_28rem]">
            <div className="space-y-1.5 p-3">
              <div className="flex items-center gap-1.5"><b className="text-[14px]">M/s.</b><input value={d.client} onChange={(e) => set({ client: e.target.value })} className={`${FIELD} text-[14px] font-bold`} placeholder="Company name" /></div>
              <textarea value={d.address} onChange={(e) => set({ address: e.target.value })} rows={2} placeholder="Address" className={`${FIELD} resize-y`} />
              <div className="flex items-center gap-1.5"><span className="whitespace-nowrap text-[12px] font-semibold">Kind Attn.:</span><input value={d.attn} onChange={(e) => set({ attn: e.target.value })} className={FIELD} /></div>
            </div>
            <div className="border-l border-stone-700 text-[12px]">
              <div className="grid grid-cols-[2.8fr_1.3fr_1fr]">
                <div className="border-b border-stone-700 px-2 pt-1.5" style={{ color: GREEN }}>P.I. No.</div>
                <div className="border-b border-l border-stone-700 px-2 pt-1.5" style={{ color: GREEN }}>Dated</div>
                <div className="border-b border-l border-stone-700 px-2 pt-1.5" style={{ color: GREEN }}>Challan No./Date</div>
                <div className="px-1.5 pb-1.5"><textarea aria-label="P.I. No." rows={2} value={d.piNo} onChange={(e) => set({ piNo: e.target.value.replace(/[\r\n]+/g, "") })} className={`${FIELD} resize-none break-all text-[11.5px] font-bold`} /></div>
                <div className="border-l border-stone-700 px-1.5 pb-1.5"><input type="date" value={d.date} onChange={(e) => set({ date: e.target.value })} className={FIELD} /></div>
                <div className="border-l border-stone-700 px-1.5 pb-1.5"><input value={d.challan} onChange={(e) => set({ challan: e.target.value })} className={FIELD} /></div>
              </div>
              <div className="flex items-center gap-1.5 border-t border-stone-700 px-2 py-1.5"><span className="whitespace-nowrap" style={{ color: GREEN }}>P.O. No./Date</span><input value={d.poRef} onChange={(e) => set({ poRef: e.target.value })} placeholder="optional" className={FIELD} /><input type="date" value={d.poDate} onChange={(e) => set({ poDate: e.target.value })} className={`${FIELD} w-32`} /></div>
            </div>
          </div>

          {/* lines */}
          <table className="mt-2 w-full border-collapse text-[13px]">
            <thead><tr style={{ background: "#e9f5ee" }}><th className={`${head} w-12 text-center`}>S.No.</th><th className={`${head} text-left`}>Particulars</th><th className={`${head} w-20 text-center`}>Quantity</th><th className={`${head} w-28 text-right`}>Rate ({exp ? d.currency : "Rs."})</th><th className={`${head} w-32 text-right`}>Amount ({exp ? d.currency : "Rs."})</th><th className="w-20" /></tr></thead>
            <tbody>
              {d.lines.map((l) => {
                if (l.kind === "text") return (
                  <tr key={l.key}>
                    <td colSpan={5} className={cell}><textarea value={l.desc} rows={2} onChange={(e) => setLine(l.key, { desc: e.target.value })} placeholder="A line of text across the table (a heading, an option, a remark)..." className={`${FIELD} resize-y font-semibold`} /></td>
                    <td className="px-1 text-center text-[12px] leading-5"><button type="button" onClick={() => delLine(l.key)} className="font-semibold text-red-700 underline">Remove</button></td>
                  </tr>
                );
                n++;
                return (
                  <tr key={l.key}>
                    <td className={`${cell} text-center text-stone-700`}>{n}.</td>
                    <td className={cell}><textarea value={l.desc} rows={3} onChange={(e) => setLine(l.key, { desc: e.target.value })} placeholder="Particulars" className={`${FIELD} resize-y`} /></td>
                    <td className={cell}><input value={l.qty} onChange={(e) => setLine(l.key, { qty: e.target.value })} className={`${FIELD} text-center`} /></td>
                    <td className={cell}><input value={l.rate} onChange={(e) => setLine(l.key, { rate: e.target.value })} className={`${FIELD} text-right`} /></td>
                    <td className={`${cell} text-right tabular-nums`}>{money(num(l.qty) * num(l.rate), d.currency)}</td>
                    <td className="px-1 text-center text-[12px] leading-5">
                      <button type="button" onClick={() => addLine("item", l.key)} className="block w-full font-semibold text-sky-800 underline">+ Line</button>
                      <button type="button" onClick={() => addLine("text", l.key)} className="block w-full font-semibold text-sky-800 underline">+ Text</button>
                      <button type="button" onClick={() => delLine(l.key)} className="block w-full font-semibold text-red-700 underline">Remove</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="mt-1 flex gap-4 text-[12px]"><button type="button" onClick={() => addLine("item")} className="font-semibold text-sky-800 underline">+ Add a line</button><button type="button" onClick={() => addLine("text")} className="font-semibold text-sky-800 underline">+ Add a line of text</button></div>
          <div className="mt-1">{blocksAt("table")}</div>

          {/* bank details and totals */}
          <div className="mt-3 grid md:grid-cols-[19rem_1fr]">
            <div className="border border-stone-700 p-2.5">
              <div className="mb-1 text-[12px] font-bold">Bank Details</div>
              <textarea value={d.bank} onChange={(e) => set({ bank: e.target.value })} rows={6} className={`${FIELD} resize-y`} />
            </div>
            <div className="space-y-1 pl-6 text-[13px]">
              <div className="flex justify-end gap-6"><span>Total</span><b className="w-28 text-right tabular-nums">{money(basic, d.currency)}</b></div>
              {!exp ? (d.tax === "CGST+SGST"
                ? <><div className="flex justify-end gap-6"><span>CGST @ {gstPct / 2}%</span><span className="w-28 text-right tabular-nums">{money(gst / 2, d.currency)}</span></div><div className="flex justify-end gap-6"><span>SGST @ {gstPct / 2}%</span><span className="w-28 text-right tabular-nums">{money(gst / 2, d.currency)}</span></div></>
                : <div className="flex justify-end gap-6"><span>IGST @ {gstPct}%</span><span className="w-28 text-right tabular-nums">{money(gst, d.currency)}</span></div>) : null}
              <div className="flex justify-end gap-6"><b>Grand Total</b><b className="w-28 text-right tabular-nums">{money(grand, d.currency)}</b></div>
              {payRows(grand, adv, got).map(([label, v]) => <div key={label} className="flex justify-end gap-6"><span>{label}</span><span className="w-28 text-right tabular-nums">{money(v, d.currency)}</span></div>)}{got > 0 && (d.receivedRef || d.receivedBy) ? <div className="text-right text-[11px]">Advance by {d.receivedBy || "bank"}{d.receivedRef ? `, Ref. ${d.receivedRef}` : ""}{d.receivedOn ? `, on ${d.receivedOn.split("-").reverse().join(".")}` : ""}</div> : null}
            </div>
          </div>
          <div className="mt-1">{blocksAt("bank")}</div>
          <div className="mt-3">
            <div className="flex items-start gap-1.5"><span className="whitespace-nowrap pt-0.5 text-[12.5px]">Note :-</span><textarea value={d.note} onChange={(e) => set({ note: e.target.value })} rows={1} className={`${FIELD} resize-y`} /></div>
            <div className="mt-2"><div className="text-[12.5px] font-bold" style={{ color: GREEN }}>Terms &amp; Conditions:</div><textarea value={d.terms} onChange={(e) => set({ terms: e.target.value })} rows={2} placeholder="Payment, delivery, validity (optional)" className={`${FIELD} resize-y border border-dashed p-1.5`} /></div>
            <div className="mt-1">{blocksAt("end")}</div>
          </div>
          <div className="mt-8 text-right text-[13px]">For, <b>Ashoka Rolls LLP</b></div>

          {/* the footer, as printed */}
          <div className="mt-10 text-center">
            <div className="text-[10px] font-bold" style={{ color: RED }}>Ghaziabad /Ahmedabad</div>
            <div className="text-[12px]" style={{ color: GREEN }}>MANUFACTURERS OF ALL KINDS OF INDUSTRIAL AND PRINTING ROLLERS.</div>
            <div className="text-[9px]">Works (Unit-1) :- Block no. 304, Village-Chandana, Kheda- Dhola Road, Distt. - Kheda 387560 (Gujarat)</div>
            <div className="text-[9px]">Head Office &amp; Works (Unit-2) :- Plot No. 11, Site-2, Loni Road Industrial Area, Mohan Nagar, Ghaziabad-201007 (UP)</div>
          </div>
        </div>

        <div className="mx-auto mt-4 flex max-w-4xl flex-wrap items-center gap-2">
          <button className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-[13px] font-semibold hover:border-red-400">Save</button>
          <button name="then" value="pdf" className="rounded-lg bg-red-600 px-4 py-2 text-[13px] font-semibold text-white hover:bg-red-700">Save and download PDF</button>
          <Link href={`/enquiries/${enquiryId}`} className="ml-2 text-[13px] font-semibold text-stone-600 underline hover:text-red-700">Cancel</Link>
        </div>
      </form>

      {/* edit with AI */}
      {chatOpen ? (
        <aside className="fixed bottom-0 right-0 top-0 z-40 flex w-[25rem] flex-col border-l border-stone-300 bg-white shadow-xl">
          <div className="flex items-center justify-between border-b border-sky-200 bg-sky-50 px-4 py-3"><b className="text-[14px] text-sky-950">✦ Edit this PI with AI</b><button type="button" onClick={() => setChatOpen(false)} className="text-[18px] leading-none text-stone-600 hover:text-red-700">×</button></div>
          <div className="flex-1 space-y-2 overflow-y-auto px-4 py-3 text-[13.5px]">
            {chat.length === 0 ? <div className="text-stone-500">Say what to change, for example: &ldquo;make the quantity 3 on line 1&rdquo;, &ldquo;add a line for freight Rs 5,000&rdquo;, &ldquo;change the advance to 30%&rdquo;, &ldquo;add a note that delivery is in 15 days&rdquo;.</div> : null}
            {chat.map((m, i) => <div key={i} className={m.role === "user" ? "ml-8 rounded-2xl bg-sky-600 px-3 py-2 text-white" : "mr-8 rounded-2xl bg-stone-100 px-3 py-2 text-stone-900"}>{m.text}</div>)}
            {busy ? <div className="mr-8 rounded-2xl bg-stone-100 px-3 py-2 text-stone-500">Working...</div> : null}
          </div>
          <div className="flex gap-2 border-t border-stone-200 p-3">
            <textarea value={said} rows={2} onChange={(e) => setSaid(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void ask(); } }} placeholder="Message... (Enter sends)" className="flex-1 resize-none rounded-xl border border-stone-300 p-2 text-[13.5px] focus:border-sky-500 focus:outline-none" />
            <button type="button" onClick={() => void ask()} disabled={busy || said.trim().length < 2} className="rounded-xl bg-sky-600 px-4 text-[13px] font-semibold text-white disabled:opacity-50">Send</button>
          </div>
        </aside>
      ) : null}
    </div>
  );
}
