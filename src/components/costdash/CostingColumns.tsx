"use client";
// A costing as columns: Costing 1, 2, 3 ... side by side. Every column has the same boxes and drop-downs as the costing sheet, and as many new columns as wanted can be opened.
// Nothing saves while typing. Saving over a saved column keeps what it held before (costing_version_history).
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { costNewRoll } from "@/lib/costDash/newRoll";
import { costJobWork } from "@/lib/costDash/jobWork";
import { fmt } from "@/lib/costDash/format";
import { stable, type CostVersion } from "@/lib/costDash/versions";
import type { JobWorkInput, NewRollInput, Tables } from "@/lib/costDash/types";
import { jobWorkGroups, newRollGroups, price, type Bag, type Ctx, type Row } from "./costingRows";
import SendToMd from "./SendToMd";
import TotalCard from "./TotalColumns";
import RemoveLine from "./RemoveLine";
import { useVersions } from "./CostingCompare";
import type { BarProps } from "./useCosting";
import "./cd.css";

type Kind = "new_roll" | "job_work";
type Work = { inputs: Bag; typed: string[] };
type Draft = Work & { key: string; base: string };
const day = (s: string) => new Date(s).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const shown = (row: Row, v: number | string | null | undefined) => (v == null || v === "" ? "—" : typeof v === "number" ? `${row.signed && v > 0 ? "+" : ""}${fmt(row.money ? Math.round(v) : Math.round(v * 100) / 100)}` : v);
const copy = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
// what was typed or chosen, leaving out what follows the enquiry by itself
const FOLLOWS = ["client", "contact", "enquiryNo", "salesManager", "drawingNo", "rulesV"];
const own = (i: Bag) => stable(Object.fromEntries(Object.entries(i).filter(([k]) => !FOLLOWS.includes(k))));

interface Col { key: string; title: string; sub: string; note: string; inputs: Bag; typed: string[]; result: Bag; draft: boolean; dirty: boolean }

export default function CostingColumns({ kind, tables, initial, initialTyped, bar, company, roller, mdLink = false }: {
  kind: Kind; tables: Tables; initial: NewRollInput | JobWorkInput; initialTyped: string[]; bar: BarProps; company: string; roller: string; mdLink?: boolean;
}) {
  const router = useRouter();
  const compute = useMemo(() => (i: Bag): Bag => (kind === "new_roll" ? costNewRoll(i as NewRollInput, tables) : costJobWork(i as JobWorkInput, tables)), [kind, tables]);
  const [live, setLive] = useState<Work>({ inputs: initial, typed: initialTyped });
  const [status, setStatus] = useState(bar.initialStatus);
  const [stamp, setStamp] = useState(0);
  const state = useVersions(bar.enquiryId, bar.rollId, false, String(stamp));
  const { versions, quoted } = state;
  const [edits, setEdits] = useState<Record<string, Work>>({});   // what is being typed over a saved column
  const [drafts, setDrafts] = useState<Draft[]>([]);               // new columns not saved yet
  const [active, setActive] = useState("");                        // the column the formulas and rate tables are shown for
  const [pick, setPick] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const serial = useRef(0), dirtyRef = useRef(false);
  const newDraft = (from: Work): Draft => { const inputs = copy({ ...from.inputs, finalReason: "" }); return { key: `new-${++serial.current}`, inputs, typed: [...from.typed], base: stable(inputs) }; };
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirtyRef.current) e.preventDefault(); };
    // links and the Back button move inside the app without that browser warning, so ask here too
    const guard = (e: MouseEvent) => {
      if (!dirtyRef.current) return;
      const a = (e.target as HTMLElement).closest?.("a[href], [data-back]");
      if (!a || a.getAttribute("target") === "_blank" || a.getAttribute("href")?.startsWith("#")) return;
      if (window.confirm("Your costing changes are not saved. Leave without saving?")) dirtyRef.current = false;
      else { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener("beforeunload", warn);
    document.addEventListener("click", guard, true);
    return () => { window.removeEventListener("beforeunload", warn); document.removeEventListener("click", guard, true); };
  }, []);
  // the MD's link: his own column is already open when the sheet appears, filled with the costing in use (or with what he saved last)
  const [sent, setSent] = useState("");
  useEffect(() => {
    if (!mdLink || !versions || sent || drafts.length) return;
    const last = versions.filter((v) => !v.original).pop();
    const his = last && (last.note ?? "").startsWith("From Mohit") ? last : null;
    setDrafts([newDraft(his ? { inputs: his.inputs as Bag, typed: his.typed } : live)]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mdLink, versions, sent, drafts.length]);
  if (!versions) return <div className="cd clean"><div style={{ padding: 20 }}>Opening the costing…</div></div>;

  // ---- the columns: saved costings (the original first), figures changed on the full sheet but not saved as a costing, then the new ones
  const all = kind === "new_roll" ? newRollGroups() : jobWorkGroups();
  const liveResult = compute(live.inputs);
  const sameFigures = (a: { inputs: Bag; result: Bag }, b: { inputs: Bag; result: Bag }) => all.every((g) => g.rows.every((row) => shown(row, row.value(a.inputs, a.result)) === shown(row, row.value(b.inputs, b.result))));
  const ordered: CostVersion[] = [...versions.filter((v) => v.original), ...versions.filter((v) => !v.original)];
  const kept = ordered.map((v, k) => ({ key: String(v.id), title: `Costing ${k + 1}`, sub: `${v.original ? "original, " : ""}${day(v.at)}`, note: v.note ?? "", inputs: v.inputs as Bag, typed: v.typed, result: v.result as Bag }));
  const isLive = (c: { inputs: Bag; result: Bag }) => own(c.inputs) === own(live.inputs) || sameFigures(c, { inputs: live.inputs, result: liveResult });
  const liveKept = kept.some(isLive);
  const saved = liveKept ? kept : [...kept, { key: "live", title: `Costing ${kept.length + 1}`, sub: kept.length ? "changed on the full sheet" : "original, as saved", note: "", inputs: live.inputs, typed: live.typed, result: liveResult }];
  const onQuote = [...saved].reverse().find(isLive)?.key;
  const cols: Col[] = [
    ...saved.map((c) => { const e = edits[c.key], dirty = !!e && stable(e.inputs) !== stable(c.inputs); return { ...c, inputs: e?.inputs ?? c.inputs, typed: e?.typed ?? c.typed, result: dirty ? compute(e.inputs) : c.result, draft: false, dirty }; }),
    ...drafts.map((d, k) => ({ key: d.key, title: `Costing ${saved.length + k + 1}`, sub: "new", note: "", inputs: d.inputs, typed: d.typed, result: compute(d.inputs), draft: true, dirty: stable(d.inputs) !== d.base })),
  ];
  const changed = cols.filter((c) => c.dirty);
  dirtyRef.current = changed.length > 0;
  const focus = cols.find((c) => c.key === active) ?? cols[cols.length - 1];

  const setIn = (key: string, patch: Bag, typedKey?: string | string[]) => {
    const add = typedKey == null ? [] : Array.isArray(typedKey) ? typedKey : [typedKey];
    const apply = (w: Work): Work => ({ inputs: { ...w.inputs, ...patch }, typed: [...new Set([...w.typed, ...add])] });
    if (key.startsWith("new-")) { setDrafts((list) => list.map((d) => (d.key === key ? { ...d, ...apply(d) } : d))); return; }
    const was = saved.find((c) => c.key === key);
    if (was) setEdits((m) => ({ ...m, [key]: apply(m[key] ?? { inputs: was.inputs, typed: was.typed }) }));
  };
  const ctxOf = (c: Col): Ctx => ({ T: tables, i: c.inputs, r: c.result, set: (p, k) => setIn(c.key, p, k), editing: !mdLink || c.draft, typed: c.typed, pick, setPick, canEditRates: !mdLink && bar.canApprove });

  // ---- saving
  const post = async (url: string, body: Record<string, unknown>) => {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enquiry_id: bar.enquiryId, roll_id: bar.rollId, ...body }) });
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    if (!r.ok || !j.ok) throw new Error(j.error ?? "Could not save");
  };
  /** The costing the quotation reads becomes these figures. */
  const makeCurrent = async (w: Work) => { await post("/api/costing", { action: "save", kind, inputs: w.inputs, typed: w.typed }); setLive(w); setStatus("draft"); };
  const keepLive = () => post("/api/costing/versions", { kind, inputs: live.inputs, typed: live.typed, keep: true, original: versions.length === 0, note: versions.length === 0 ? "As saved before the first change" : "Changes made on the full sheet" });
  const saveColumns = async (list: Col[]) => {
    setBusy(true); setErr("");
    try {
      let safe = liveKept;   // figures that are only on the full sheet are kept as a costing of their own before anything replaces them
      for (const c of [...list.filter((x) => !x.draft), ...list.filter((x) => x.draft)]) {
        const note = String(c.inputs.finalReason ?? "").trim();
        const w: Work = { inputs: c.inputs, typed: c.typed };
        if (c.draft) {
          if (!safe) { await keepLive(); safe = true; }
          await makeCurrent(w);
          await post("/api/costing/versions", { kind, inputs: w.inputs, typed: w.typed, note });
          setDrafts((d) => d.filter((x) => x.key !== c.key));
        } else if (c.key === "live") {
          if (!versions.length) await keepLive();
          await makeCurrent(w);
        } else {
          await post("/api/costing/versions", { action: "update", version_id: Number(c.key), kind, inputs: w.inputs, typed: w.typed });
          if (c.key === onQuote) await makeCurrent(w);
        }
        setEdits((m) => { const rest = { ...m }; delete rest[c.key]; return rest; });
      }
      setStamp((x) => x + 1); router.refresh();
    } catch (e) { setErr((e as Error).message || "Could not reach the app. Try again."); setStamp((x) => x + 1); }
    setBusy(false);
  };
  /** The MD's own column is kept as the next costing. It does not replace the costing in use. */
  const mdSave = async (c: Col) => {
    setBusy(true); setErr("");
    try {
      if (!liveKept) await keepLive();
      await post("/api/costing/versions", { kind, inputs: c.inputs, typed: c.typed, note: String(c.inputs.finalReason ?? "").trim() });
      setSent(c.title); setDrafts([]); setActive(""); setStamp((x) => x + 1);
    } catch (e) { setErr((e as Error).message || "Not saved. Try again."); setStamp((x) => x + 1); }
    setBusy(false);
  };
  const lastSaved = saved[saved.length - 1];
  const hisWaiting = !!lastSaved && lastSaved.note.startsWith("From Mohit") && lastSaved.key !== onQuote;
  const approveText = mdLink ? `Approve ${saved.find((c) => c.key === onQuote)?.title ?? "costing"}${hisWaiting ? " (without your changes)" : ""}` : "Mark as approved";
  const addColumn = (from?: Col) => { const c = from ?? cols[cols.length - 1]; const d = newDraft(c ?? live); setDrafts((l) => [...l, d]); setActive(d.key); };
  const drop = (c: Col) => {
    if (c.dirty && !window.confirm(c.draft ? `Remove ${c.title} without saving it?` : `Undo the changes typed in ${c.title}?`)) return;
    if (c.draft) setDrafts((l) => l.filter((x) => x.key !== c.key)); else setEdits((m) => { const rest = { ...m }; delete rest[c.key]; return rest; });
  };
  const forQuote = async (c: Col) => {
    if (!window.confirm(`Use ${c.title} for the quotation? An approval, if any, is removed.`)) return;
    setErr(""); try { await makeCurrent({ inputs: c.inputs, typed: c.typed }); router.refresh(); } catch (e) { setErr((e as Error).message); }
  };
  const approve = async (undo: boolean) => {
    setErr("");
    try { await post("/api/costing", undo ? { action: "unapprove" } : { action: "approve" }); setStatus(undo ? "draft" : "approved"); router.refresh(); } catch (e) { setErr((e as Error).message); }
  };

  const dirty = changed.length > 0;
  const groups = all.filter((g) => !g.title.startsWith("9 ") && cols.some((c) => !g.on || g.on(c.inputs, c.result)));
  const head = live.inputs;   // the client and enquiry are the same for every costing: shown once, above the columns
  const facts: [string, React.ReactNode][] = [
    // looks like the other details; on our own screen it can still be clicked and typed over
    ["Client / lead", bar.clientKind || "—"], ["Location / contact", mdLink ? focus?.inputs.contact || head.contact || "—" : <input key="c" type="text" className="plain" aria-label="Location or contact" list="cd-contacts" autoComplete="off" value={focus?.inputs.contact ?? head.contact ?? ""} placeholder="pick or type" onChange={(e) => focus && setIn(focus.key, { contact: e.target.value }, "contact")} style={{ width: `${Math.max(String(focus?.inputs.contact ?? head.contact ?? "").length + 3, 14)}ch` }} />],
    ["Sales manager", head.salesManager || "—"], ["Enquiry date", head.enquiryNo || "—"],
    ["Drawing", bar.drawings?.length ? <span className="flex flex-wrap gap-x-3">{bar.drawings.slice(0, 4).map((d, k) => <a key={k} href={d.href} target="_blank" rel="noreferrer" title={d.name} style={{ textDecoration: "underline", color: "var(--ok)" }}>{d.name.length > 30 ? d.name.slice(0, 28) + "…" : d.name}</a>)}</span> : "No drawing"],
  ];
  const W = "var(--colw, 250px)";   // narrower on the MD's phone (cd.css)
  const cell: React.CSSProperties = { padding: "2px 8px", textAlign: "left", borderLeft: "1px solid var(--line)", width: W, minWidth: W, maxWidth: W, whiteSpace: "normal" };
  const first: React.CSSProperties = { padding: "2px 10px", textAlign: "left", width: "var(--firstw, 210px)", minWidth: "var(--firstmin, 200px)", maxWidth: "var(--firstmax, 230px)", position: "sticky", left: 0, zIndex: 2, background: "var(--card)" };
  const ruleCell: React.CSSProperties = { padding: "2px 10px", textAlign: "left", borderLeft: "1px solid var(--line)", fontSize: 11, lineHeight: 1.3, fontWeight: 400, color: "var(--mut)", width: 330, minWidth: 220, maxWidth: 360 };
  const small: React.CSSProperties = { fontSize: 10.5, padding: "1px 8px", minHeight: 0 };
  const tab = (r: BarProps["rolls"][number], i: number) => (
    <a key={r.id} href={`/enquiries/${bar.enquiryId}/costing?roll=${r.id}`} title={r.label} style={{ textDecoration: "none", border: r.id === bar.rollId ? "2px solid #1b2130" : "1px solid var(--line)", borderRadius: 6, padding: "4px 10px", background: r.id === bar.rollId ? "#1b2130" : "#fff", color: r.id === bar.rollId ? "#fff" : "#111", fontWeight: 700, fontSize: 12 }}>{i + 1}. {r.short}</a>
  );

  return (
    <div className={mdLink ? "cd clean mdv" : "cd clean"}>
      <datalist id="cd-contacts">{(bar.contactOptions ?? []).map((o) => <option key={o} value={o} />)}</datalist>
      <div className="bar" style={{ flexWrap: "wrap" }}>
        <Link href={`/enquiries/${bar.enquiryId}`} className="btn">← Enquiry</Link>
        {bar.rolls.length > 1 ? bar.rolls.map((r, i) => <span key={r.id} style={{ display: "inline-flex", gap: 4 }}>{tab(r, i)}{mdLink ? null : <RemoveLine enquiryId={bar.enquiryId} rollId={r.id} name={`${i + 1}. ${r.short}`} current={r.id === bar.rollId} />}</span>) : null}
        <span style={{ flex: 1 }} />
        {status === "approved" ? <span className="pill ok">Approved{bar.approvedBy ? ` by ${bar.approvedBy}` : ""}</span> : <span className="pill draft">Not approved yet</span>}
        <SendToMd enquiryId={bar.enquiryId} disabled={dirty} />
        {bar.canApprove ? (status === "approved" ? <button className="btn" onClick={() => void approve(true)}>Withdraw approval</button> : mdLink && dirty ? null : <button className={mdLink ? "btn go" : "btn"} disabled={dirty} title={dirty ? "Save or undo the changes first" : ""} onClick={() => void approve(false)}>{approveText}</button>) : null}
        <Link href={`/enquiries/${bar.enquiryId}/quote`} className="btn">Make quotation</Link>
        <Link href={`/enquiries/${bar.enquiryId}/costing?${bar.rollId ? `roll=${bar.rollId}&` : ""}full=1`} className="btn no-share" title="The single costing sheet">Full sheet</Link>
      </div>

      <div style={{ display: "flex", flexWrap: "wrap", columnGap: 12, rowGap: 4, alignItems: "baseline", margin: "8px 0 4px" }}>
        <span style={{ fontSize: 18, fontWeight: 800 }}>{company}</span>
        <span style={{ fontSize: 13.5, fontWeight: 600 }}>{roller}</span>
        {quoted.length ? <span style={{ fontSize: 13 }}>Quoted: {quoted.map((q, k) => <span key={k}>{k ? " · " : ""}<b>{q.no}{q.revision > 0 ? ` Rev ${q.revision}` : ""}</b> {day(q.date)} <b>Rs {fmt(Math.round(q.price))}</b></span>)}</span> : null}
        <span style={{ flex: 1 }} />
        <button type="button" className="btn go no-share" style={{ fontSize: 13.5, padding: "6px 16px", alignSelf: "center" }} onClick={() => addColumn()}>+ Revision column</button>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", columnGap: 18, rowGap: 2, fontSize: 12.5, marginBottom: 8 }}>
        {facts.map(([k, v]) => <span key={k}><span style={{ color: "var(--mut)" }}>{k}: </span><b style={{ fontWeight: 600 }}>{v}</b></span>)}
      </div>

      {mdLink ? (
        <div className="md-box" style={{ border: "2px solid #d97706", borderRadius: 10, background: "#fef3c7", color: "#111", padding: "8px 12px", marginBottom: 8, fontSize: 14, fontWeight: 600, maxWidth: 720 }}>
          {sent ? (
            <>Saved. Shilpi will see your changes as {sent}. <button type="button" className="btn" style={{ marginLeft: 8, fontSize: 13 }} onClick={() => setSent("")}>Change something more</button></>
          ) : "The yellow column is yours. Change any figure there and press Save. Nothing to change? Just press Approve."}
        </div>
      ) : null}

      <div style={{ border: "2px solid var(--hd)", borderRadius: 10, overflowX: "auto", background: "var(--card)", width: "fit-content", maxWidth: "100%" }}>
        <table className="colv" style={{ borderCollapse: "collapse", fontSize: 13, width: "auto" }}>
          <thead>
            <tr style={{ borderBottom: "2px solid var(--line)" }}>
              <th style={first} />
              {cols.map((c) => {
                const p = price(c.inputs, c.result), yellow = c.draft || c.dirty;
                return (
                  <th key={c.key} title={c.note || undefined} onClick={() => setActive(c.key)} style={{ ...cell, padding: "4px 8px", verticalAlign: "top", background: yellow ? "#fef3c7" : undefined, color: yellow ? "#111" : undefined, fontWeight: 400, fontSize: 11.5 }}>
                    <div><b style={{ fontSize: 13.5 }}>{c.title}</b> · {c.dirty ? "changed, not saved" : mdLink && c.draft ? "yours to change" : c.sub}{c.key === onQuote && cols.length > 1 ? <b style={{ color: "var(--ok)" }}> · in use</b> : null}</div>
                    {c.note.startsWith("From Mohit") ? <div style={{ fontWeight: 700, fontSize: 12 }}>{c.note}</div> : null}
                    <div style={{ marginTop: 3 }}>
                      {([["Costing price", c.result.total],
                        // the final price appears once one has been given (after the MD has seen the costing); the quoted price once a quotation is made
                        ...(c.inputs.finalPrice != null ? [["Final price", p]] : []),
                        ...(quoted.length ? [["Quoted price", c.inputs.quotedPrice ?? (p != null ? quoted.find((x) => Math.round(x.price) === Math.round(p))?.price ?? null : null)]] : [])] as [string, number | null | undefined][]).filter(([k, v]) => k !== "Quoted price" || v != null).map(([k, v]) => (
                        <div key={k} style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "baseline", columnGap: 10 }}>
                          <span style={{ fontSize: 12 }}>{k}</span>
                          <b style={{ fontSize: 14, fontVariantNumeric: "tabular-nums" }}>{v == null ? "NA" : `Rs ${fmt(Math.round(v))}`}</b>
                        </div>
                      ))}
                    </div>
                    {mdLink && c.draft && c.dirty ? (
                      <div className="md-box" style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 5 }}>
                        <button type="button" className="btn go" style={{ fontSize: 13.5, padding: "6px 12px" }} disabled={busy} onClick={() => void mdSave(c)}>{busy ? "Saving…" : "Save my changes"}</button>
                        <button type="button" className="btn" style={{ fontSize: 12 }} onClick={() => setDrafts([])}>Undo</button>
                      </div>
                    ) : null}
                    <div className="no-share" style={{ display: "flex", flexWrap: "wrap", gap: 4, marginTop: 3 }}>
                      {c.dirty ? <button type="button" className="btn go" style={small} disabled={busy} onClick={() => void saveColumns([c])}>Save {c.title}</button> : null}
                      {c.dirty && !c.draft ? <button type="button" className="btn" style={small} onClick={() => drop(c)}>Undo</button> : null}
                      {c.draft ? <button type="button" className="btn" style={small} onClick={() => drop(c)}>Remove</button> : null}
                      {!c.draft && !c.dirty && c.key !== onQuote ? <button type="button" className="btn" style={small} onClick={() => void forQuote(c)}>Use for quotation</button> : null}
                    </div>
                  </th>
                );
              })}
              <th className="no-share" style={{ ...ruleCell, verticalAlign: "bottom", fontWeight: 700 }}>Formula / rule{cols.length > 1 ? ` (${focus.title})` : ""}</th>
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => [
              <tr key={g.title}><td colSpan={cols.length + 2} style={{ background: "var(--hd)", color: "#fff", fontWeight: 800, fontSize: 11.5, letterSpacing: ".05em", textTransform: "uppercase", padding: "4px 12px" }}>{g.title}</td></tr>,
              ...g.rows.filter((row) => row.label !== "Flange size" && row.label !== "Bearing size").map((row) => {
                const rule = !g.on || g.on(focus.inputs, focus.result) ? row.rule?.(ctxOf(focus)) : null;
                return (
                  <tr key={g.title + row.label} style={{ borderBottom: "1px solid var(--line)", fontWeight: row.strong ? 800 : 400 }}>
                    <td style={first}>{row.label}</td>
                    {cols.map((c, k) => {
                      const applies = !g.on || g.on(c.inputs, c.result);
                      const v = applies ? row.value(c.inputs, c.result) : null;
                      const before = k ? row.value(cols[k - 1].inputs, cols[k - 1].result) : v;
                      const differs = k > 0 && shown(row, v) !== shown(row, before);
                      const bg = differs ? "#fde68a" : c.draft || c.dirty ? "#fef3c7" : undefined;
                      const box = !!row.control && applies && v !== "not used" && (!mdLink || c.draft);
                      return (
                        <td key={c.key} className={mdLink && c.draft ? "md-box" : undefined} onFocusCapture={() => setActive(c.key)} onClickCapture={() => setActive(c.key)} style={{ ...cell, textAlign: box ? "left" : "right", background: bg, color: bg ? "#111" : undefined }}>
                          {box ? row.control!(ctxOf(c)) : shown(row, v)}
                          {applies && row.sub && v != null ? <div style={{ fontSize: 10.5, fontWeight: 400, opacity: 0.8 }}>{row.sub(c.inputs, c.result)}</div> : null}
                        </td>
                      );
                    })}
                    <td className="no-share" style={ruleCell}>{rule}</td>
                  </tr>
                );
              }),
              g.extra && (!g.on || g.on(focus.inputs, focus.result)) ? <tr key={g.title + "-extra"}><td colSpan={cols.length + 2} style={{ padding: "0 10px 4px", maxWidth: 0 }}><div key={focus.key} className={mdLink && focus.draft ? "md-box" : undefined}>{g.extra(ctxOf(focus))}</div></td></tr> : null,
            ])}
          </tbody>
        </table>
      </div>

      <TotalCard kind={kind} cols={cols} focus={focus} quoted={!mdLink && quoted.length > 0} onSet={setIn} md={mdLink && focus.draft} />
      {mdLink && dirty ? (
        <div className="md-box" style={{ position: "sticky", bottom: 0, zIndex: 5, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", marginTop: 10, padding: "8px 12px", border: "2px solid #d97706", borderRadius: 10, background: "#fef3c7", color: "#111" }}>
          <b style={{ flex: 1 }}>{changed[0].title}: Rs {changed[0].result.total == null ? "NA" : fmt(Math.round(changed[0].result.total))} · not saved yet</b>
          <button type="button" className="btn go" style={{ fontSize: 15, padding: "9px 20px" }} disabled={busy} onClick={() => void mdSave(changed[0])}>{busy ? "Saving…" : "Save my changes"}</button>
        </div>
      ) : null}

      {dirty ? (
        <div className="no-share" style={{ position: "sticky", bottom: 0, zIndex: 5, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", marginTop: 10, padding: "8px 12px", border: "2px solid #d97706", borderRadius: 10, background: "#fef3c7", color: "#111" }}>
          <b style={{ flex: 1 }}>Not saved yet: {changed.map((c) => c.title).join(", ")}</b>
          <button type="button" className="btn go" disabled={busy} onClick={() => void saveColumns(changed)}>{busy ? "Saving…" : changed.length > 1 ? "Save all changes" : `Save ${changed[0].title}`}</button>
        </div>
      ) : null}
      {err ? <div style={{ marginTop: 8, color: "var(--red)", fontWeight: 700 }}>{err}</div> : null}
    </div>
  );
}
