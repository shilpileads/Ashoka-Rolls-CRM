"use client";
// Discount discussion, inside the costing sheet: Costing 1 (the original), 2, 3 ... side by side, in every section and in the total, with the price quoted.
// A figure that differs from the column before it is yellow. Every costing tried can be saved with a note; nothing is overwritten.
import { Fragment, useCallback, useEffect, useState } from "react";
import { fmt } from "@/lib/costDash/format";
import { versionRows, type CostVersion, type QuotedPrice, type Section, type VersionRow } from "@/lib/costDash/versions";

export function useVersions(enquiryId: number, rollId: number | null, off: boolean, stamp: string) {
  const [versions, setVersions] = useState<CostVersion[] | null>(null);
  const [quoted, setQuoted] = useState<QuotedPrice[]>([]);
  const load = useCallback(() => {
    if (off) return;
    void fetch(`/api/costing/versions?enquiry=${enquiryId}${rollId ? `&roll=${rollId}` : ""}`).then((r) => r.json()).then((j: { versions?: CostVersion[]; quoted?: QuotedPrice[] }) => { setVersions(j.versions ?? []); setQuoted(j.quoted ?? []); }).catch(() => undefined);
  }, [enquiryId, rollId, off]);
  // read again after each save: the first change after a quotation keeps the original by itself
  useEffect(() => { load(); }, [load, stamp]);
  const original = versions?.find((v) => v.original) ?? null;
  return { versions, quoted, load, original };
}
type State = ReturnType<typeof useVersions>;
type Kind = "new_roll" | "job_work";

/** "Original Rs 1,42,602: now Rs 9,229 lower" for the heading of the sheet. */
export function againstOriginal(o: CostVersion | null, total: number | null): string {
  if (!o || o.total == null || total == null) return "";
  const d = Math.round(total) - Math.round(o.total);
  return `Original costing Rs ${fmt(Math.round(o.total))}${d ? `: now Rs ${fmt(Math.abs(d))} ${d < 0 ? "lower" : "higher"}` : ": same now"}`;
}

const day = (s: string) => new Date(s).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const show = (v: number | string | null | undefined) => (v == null || v === "" ? "—" : typeof v === "number" ? fmt(Math.round(v * 100) / 100) : v);
const same = (a: number | string | null | undefined, b: number | string | null | undefined) => String(typeof a === "number" ? Math.round(a * 100) / 100 : a ?? "") === String(typeof b === "number" ? Math.round(b * 100) / 100 : b ?? "");

interface Col { key: string; title: string; sub: string; note: string; rows: VersionRow[]; version: CostVersion | null }

/** The columns: every saved costing in order (the original first), then the sheet as it is now when it differs from the last of them. */
function columns(kind: Kind, inputs: object, result: object, versions: CostVersion[]): { cols: Col[]; unsaved: boolean } {
  const ordered = [...versions.filter((v) => v.original), ...versions.filter((v) => !v.original)];
  const cols: Col[] = ordered.map((v, k) => ({ key: String(v.id), title: `Costing ${k + 1}`, sub: `${v.original ? "original, " : ""}${day(v.at)}`, note: v.note ?? "", rows: versionRows(kind, v.inputs, v.result), version: v }));
  const now = versionRows(kind, inputs, result);
  const equal = (c: Col) => c.rows.every((r, k) => same(r.value, now[k]?.value));
  const twin = [...cols].reverse().find(equal);
  if (twin) twin.sub += " · on the sheet";
  else cols.push({ key: "now", title: `Costing ${cols.length + 1}`, sub: "on the sheet now, not saved", note: "", rows: now, version: null });
  return { cols, unsaved: !twin };
}

const cell: React.CSSProperties = { padding: "4px 10px", textAlign: "right", whiteSpace: "nowrap", borderLeft: "1px solid var(--line)" };
const first: React.CSSProperties = { padding: "4px 10px", textAlign: "left", whiteSpace: "nowrap" };
const YELLOW: React.CSSProperties = { background: "#fde68a", color: "#111" };

function Head({ cols, onUse }: { cols: Col[]; onUse?: (v: CostVersion) => void }) {
  return (
    <thead>
      <tr style={{ verticalAlign: "top", borderBottom: "2px solid var(--line)" }}>
        <th style={first} />
        {cols.map((c) => (
          <th key={c.key} style={{ ...cell, minWidth: 120, background: c.version ? undefined : "#fef3c7", color: c.version ? undefined : "#111" }}>
            <div style={{ fontWeight: 800 }}>{c.title}</div>
            <div style={{ fontWeight: 400, fontSize: 10.5 }}>{c.sub}</div>
            {onUse && c.note ? <div style={{ fontWeight: 400, fontSize: 11, whiteSpace: "normal", maxWidth: 200, marginLeft: "auto" }}>{c.note}</div> : null}
            {onUse && c.version && !c.sub.includes("on the sheet") ? <button type="button" className="btn" style={{ marginTop: 3, fontSize: 10.5 }} title="Puts these figures back on the sheet" onClick={() => onUse(c.version as CostVersion)}>Use these figures</button> : null}
          </th>
        ))}
      </tr>
    </thead>
  );
}

function Line({ label, values, strong, signed, delta }: { label: string; values: (number | string | null | undefined)[]; strong?: boolean; signed?: boolean; delta?: boolean }) {
  return (
    <tr style={{ borderBottom: "1px solid var(--line)", fontWeight: strong ? 800 : 400 }}>
      <td style={first}>{label}</td>
      {values.map((v, k) => {
        const changed = k > 0 && !same(v, values[k - 1]);
        const d = delta && k > 0 && typeof v === "number" && typeof values[0] === "number" ? Math.round(v - (values[0] as number)) : 0;
        return (
          <td key={k} style={{ ...cell, ...(changed ? YELLOW : {}) }}>
            {signed && typeof v === "number" && v > 0 ? "+" : ""}{show(v)}
            {d ? <div style={{ fontSize: 10.5, fontWeight: 700, color: changed ? (d < 0 ? "#b91c1c" : "#047857") : d < 0 ? "var(--red)" : "var(--ok)" }}>{d < 0 ? "−" : "+"}{fmt(Math.abs(d))}</div> : null}
          </td>
        );
      })}
    </tr>
  );
}

/** Inside one section of the sheet: that section's figures, one column for each costing. */
export function Was({ kind, sec, inputs, result, state }: { kind: Kind; sec: Section; inputs: object; result: object; state: State }) {
  const { versions } = state;
  if (!versions?.length || sec === "total") return null;   // the total section has the full comparison
  const { cols } = columns(kind, inputs, result, versions);
  if (cols.length < 2) return null;                       // nothing to compare with yet
  if (sec === "main") return null;
  const rows = cols[0].rows.map((r, k) => ({ label: r.label, values: cols.map((c) => c.rows[k]?.value), sec: r.sec }))
    .filter((r) => r.sec === sec && r.values.some((v) => v != null && v !== "" && v !== 0));
  // sleeve / other charges are shown only when they differ
  if (!rows.length || (sec === "other" && rows.every((r) => r.values.every((v) => same(v, r.values[0]))))) return null;
  return (
    <div style={{ marginTop: 10, border: "1px solid var(--line)", borderRadius: 8, overflowX: "auto", background: "var(--card)" }}>
      <table style={{ borderCollapse: "collapse", fontSize: 12.5 }}>
        <Head cols={cols} />
        <tbody>{rows.map((r) => <Line key={r.label} label={r.label} values={r.values} strong={/cost$|\(Rs\)$|^Machining/.test(r.label)} />)}</tbody>
      </table>
    </div>
  );
}

const GROUPS: [Section, string][] = [
  ["main", "Roller"], ["pipe", "1 · Pipe"], ["hub", "2a · Hub / Gudgeons"], ["flange", "2b · Flange"], ["shaft", "4 · Shaft"], ["margin", "5 · Value addition"],
  ["coating", "Coating"], ["grinding", "Grinding"], ["repair", "Repair"], ["machining", "7 · Machining"], ["other", "8 · Other charges"], ["total", "Total and price"],
];

/** In the total section: every costing side by side, part by part, with the total and the price; the quotation; and saving the next costing. */
export function Versions({ kind, enquiryId, rollId, inputs, result, typed, state, onUse }: {
  kind: Kind; enquiryId: number; rollId: number | null; inputs: object; result: object; typed: string[];
  state: State; onUse: (inputs: object, typed: string[]) => void;
}) {
  const { versions, quoted, load } = state;
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  if (!versions) return null;
  const { cols, unsaved } = columns(kind, inputs, result, versions);
  const reason = String((inputs as { finalReason?: string }).finalReason ?? "").trim();

  const record = async (text: string, asOriginal = false) => {
    setBusy(true); setErr("");
    try {
      const r = await fetch("/api/costing/versions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enquiry_id: enquiryId, roll_id: rollId, kind, inputs, typed, note: text, original: asOriginal }) });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!r.ok || !j.ok) setErr(j.error ?? "Could not save it"); else { setNote(""); load(); }
    } catch { setErr("Could not reach the app. Try again."); }
    setBusy(false);
  };
  const use = async (v: CostVersion) => {
    if (!window.confirm("Put the figures of that costing back on the sheet? What is on the sheet now is saved as a costing first, so nothing is lost. An approval, if any, is removed.")) return;
    if (unsaved) await record("The sheet as it was before going back");
    onUse(v.inputs, v.typed);
  };

  if (!versions.length) {
    return (
      <div style={{ marginTop: 12, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
        <span>To compare discounts later, keep this sheet as the first costing.</span>
        <button type="button" className="btn go" disabled={busy} onClick={() => void record("", true)}>Save this as Costing 1</button>
        {err ? <span style={{ color: "var(--red)", fontWeight: 700 }}>{err}</span> : null}
      </div>
    );
  }
  const at = (label: string) => cols.map((c) => c.rows.find((r) => r.label === label)?.value);
  const quote = quoted[0];
  const price = at("Final price");
  return (
    <div style={{ marginTop: 14 }}>
      <div id="all-costings" style={{ fontSize: 14, fontWeight: 800, marginBottom: 4 }}>All costings side by side</div>
      {quoted.length ? <div style={{ fontSize: 12.5, marginBottom: 6 }}>Quoted to the client: {quoted.map((q, k) => <span key={k}>{k ? " · " : ""}<b>{q.no}{q.revision > 0 ? ` Rev ${q.revision}` : ""}</b> on {day(q.date)}: <b>Rs {fmt(Math.round(q.price))}</b></span>)}</div> : null}
      <div style={{ border: "2px solid var(--hd)", borderRadius: 8, overflowX: "auto", background: "var(--card)" }}>
        <table style={{ borderCollapse: "collapse", fontSize: 13 }}>
          <Head cols={cols} onUse={(v) => void use(v)} />
          <tbody>
            {GROUPS.map(([sec, title]) => {
              // each section of the sheet, as on the sheet itself; a section that does not apply to this roller is left out
              const rows = cols[0].rows.map((r, k) => ({ label: r.label, sec: r.sec, values: cols.map((c) => c.rows[k]?.value) })).filter((r) => r.sec === sec && sec !== "total" && r.values.some((v) => v != null && v !== "" && v !== 0));
              if (sec !== "total" && !rows.length) return null;
              return (
                <Fragment key={sec}>
                  <tr><td colSpan={cols.length + 1} style={{ background: "var(--hd)", color: "#fff", fontWeight: 800, fontSize: 11, letterSpacing: ".05em", textTransform: "uppercase", padding: "3px 10px" }}>{title}</td></tr>
                  {rows.map((r) => <Line key={r.label} label={r.label} values={r.values} strong={/cost$|\(Rs\)$|^Machining/.test(r.label)} />)}
                  {sec === "total" ? (
                    <>
                      <Line label="Costing total" values={at("Costing total, one roller")} strong delta />
                      <Line label="Price given" values={price} strong delta />
                      <Line label="Price above (+) or below (−) costing" values={at("Final price above (+) or below (−) costing")} signed />
                      {quote ? <Line label={`Price against quoted Rs ${fmt(Math.round(quote.price))}`} values={price.map((v) => (typeof v === "number" ? v - Math.round(quote.price) : null))} signed /> : null}
                    </>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", paddingTop: 8 }}>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={reason || "Note: e.g. Mohit asked to reduce the price"} style={{ flex: 1, minWidth: 220, padding: "6px 9px", border: "1px solid var(--line)", borderRadius: 6 }} />
        <button type="button" className="btn go" disabled={busy || !unsaved} title={unsaved ? "Keeps the figures on the sheet as the next costing" : "Change a figure or the final price first"} onClick={() => void record(note.trim() || reason)}>{busy ? "Saving…" : unsaved ? `Save this as Costing ${cols.length}` : "Already saved"}</button>
      </div>
      {err ? <div style={{ paddingTop: 6, color: "var(--red)", fontWeight: 700 }}>{err}</div> : null}
    </div>
  );
}

/** Under the sheet: one button to revise the price. It opens the costing as columns, where a revision column sits beside the original. */
export function ReviseLink({ enquiryId, rollId }: { enquiryId: number; rollId: number | null }) {
  return (
    <div style={{ marginTop: 12 }}>
      <a href={`/enquiries/${enquiryId}/costing?${rollId ? `roll=${rollId}&` : ""}cols=1`} className="btn go no-share">+ Revision column</a>
      <span style={{ marginLeft: 10, fontSize: 12.5 }}>To try a different price: the original stays, the revision sits beside it.</span>
    </div>
  );
}

/** A section's total for each costing, for its heading; nothing until there are two costings to show. */
export function headCosts(kind: Kind, inputs: object, result: object, state: State, label: string): { title: string; value: string; now: boolean }[] | undefined {
  if (!state.versions?.length) return undefined;
  const { cols } = columns(kind, inputs, result, state.versions);
  if (cols.length < 2) return undefined;
  return cols.map((c) => { const v = c.rows.find((r) => r.label === label)?.value; return { title: c.title, value: typeof v === "number" ? `Rs ${fmt(Math.round(v))}` : "NA", now: !c.version || c.sub.includes("on the sheet") }; });
}
/** The price and costing of each costing, for the heading of the whole sheet. */
export function headTotals(kind: Kind, inputs: object, result: object, state: State): { title: string; sub: string; price: number | null; costing: number | null; now: boolean }[] | undefined {
  if (!state.versions?.length) return undefined;
  const { cols } = columns(kind, inputs, result, state.versions);
  if (cols.length < 2) return undefined;
  const num = (c: Col, label: string) => { const v = c.rows.find((r) => r.label === label)?.value; return typeof v === "number" ? v : null; };
  return cols.map((c) => ({ title: c.title, sub: c.version ? (c.sub.includes("on the sheet") ? "on the sheet" : c.sub) : "now, not saved", price: num(c, "Final price"), costing: num(c, "Costing total, one roller"), now: !c.version || c.sub.includes("on the sheet") }));
}
