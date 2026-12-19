"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import RemoveLine from "./RemoveLine";
import { useRouter } from "next/navigation";
import SendToMd from "./SendToMd";
import "./cd.css";

export interface BarProps {
  kind: "new_roll" | "job_work"; enquiryId: number; rollId: number | null;
  clientKind?: string;                // "Existing client" or "New lead" (with a count of past orders)
  contactOptions?: string[];          // contact persons and cities already in the app for this company
  sources?: Record<string, string>;   // where each value came from (drawing / client / sales mgr / enquiry)
  rolls: { id: number; label: string; short: string; status: "none" | "draft" | "approved"; need: boolean }[];
  initialStatus: "draft" | "approved" | "none"; approvedBy: string | null; approvedAt: string | null; approvedTotal: number | null;
  drawings?: { name: string; href: string; key?: string }[];   // the drawing files kept with the enquiry (opened from the clean sheet's header)
  enqEdit?: { managerId: number | null; managers: { id: number; name: string }[]; dateIso: string | null };   // what the sheet's enquiry fields (company, sales manager, date) can be changed to
  clean?: boolean;                    // the clean sheet is showing (the links keep it)
  canSwitchView?: boolean;            // show the button that switches between the clean and the detailed sheet (off while the clean sheet is the only one)
  canApprove: boolean; hasSaved: boolean; approvers: { id: number; name: string }[]; defaultApprover: number | null; approvedAtTxt: string | null;
}

/** Holds the inputs of one costing, works the result out with the pure function on every change, saves by itself (the server recomputes), and carries the approval state. */
export function useCosting<I extends object, R extends { total: number | null }>(a: { initial: I; blank: I; initialTyped: string[]; compute: (i: I) => R; props: BarProps }) {
  const { props } = a;
  const router = useRouter();
  const [inputs, setInputs] = useState<I>(a.initial);
  const [typed, setTyped] = useState<string[]>(a.initialTyped);
  const [status, setStatus] = useState<"draft" | "approved" | "none">(props.initialStatus);
  const [saved, setSaved] = useState<"idle" | "saving" | "saved" | "error">(props.hasSaved ? "saved" : "idle");
  const [err, setErr] = useState("");
  const [savedAt, setSavedAt] = useState("");
  const first = useRef(true);
  const { compute } = a;
  const result = useMemo(() => compute(inputs), [inputs, compute]);

  const post = useCallback(async (body: Record<string, unknown>) => {
    const r = await fetch("/api/costing", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enquiry_id: props.enquiryId, roll_id: props.rollId, ...body }) });
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; status?: "draft" | "approved" };
    return { ok: r.ok && j.ok, error: j.error, status: j.status };
  }, [props.enquiryId, props.rollId]);

  const pending = useRef<Record<string, unknown> | null>(null);
  // leaving the page inside that 0.9 s must not drop the last change: send it on the way out
  useEffect(() => {
    const flush = () => {
      const body = pending.current; if (!body) return;
      pending.current = null;
      void fetch("/api/costing", { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ enquiry_id: props.enquiryId, roll_id: props.rollId, ...body }) });
    };
    window.addEventListener("pagehide", flush);
    return () => { window.removeEventListener("pagehide", flush); flush(); };
  }, [props.enquiryId, props.rollId]);
  // autosave 0.9 s after the last change; an edit after approval puts the costing back to draft (the server does that)
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    setSaved("saving");
    pending.current = { action: "save", kind: props.kind, inputs, typed };
    const t = setTimeout(async () => {
      pending.current = null;
      const r = await post({ action: "save", kind: props.kind, inputs, typed });
      if (r.ok) { setSaved("saved"); setStatus(r.status === "approved" ? "approved" : "draft"); setErr(""); } else { setSaved("error"); setErr(r.error ?? "Could not save"); }
    }, 900);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inputs, typed]);

  const set = useCallback((patch: Partial<I>, typedKey?: string | string[]) => {
    setInputs((p) => ({ ...p, ...patch }));
    const keys = typedKey == null ? [] : Array.isArray(typedKey) ? typedKey : [typedKey];
    if (keys.length) setTyped((p) => [...new Set([...p, ...keys])]);
  }, []);
  /** Puts the figures of a kept version on the sheet (the client and enquiry details stay as they are now); it then saves like any change. */
  const load = useCallback((from: object, fromTyped: string[]) => {
    setInputs((p) => ({ ...(from as I), ...pickHeader(p) }));
    setTyped(fromTyped);
  }, []);
  /** Clearing a typed field returns it to the automatic value. */
  const untype = useCallback((key: string) => setTyped((p) => p.filter((k) => k !== key)), []);

  const saveNow = async () => {
    setSaved("saving");
    const r = await post({ action: "save", kind: props.kind, inputs, typed });
    if (r.ok) { setSaved("saved"); setStatus(r.status === "approved" ? "approved" : "draft"); setErr(""); setSavedAt(new Date().toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false })); router.refresh(); }
    else { setSaved("error"); setErr(r.error ?? "Could not save"); return false; }
    return true;
  };
  const approve = async (approverId?: number) => {
    // make sure the latest numbers are saved first
    const s = await post({ action: "save", kind: props.kind, inputs, typed });
    if (!s.ok) { setErr(s.error ?? "Could not save"); return; }
    const r = await post({ action: "approve", approver_id: approverId });
    if (r.ok) { setStatus("approved"); setErr(""); router.refresh(); } else setErr(r.error ?? "Could not approve");
  };
  const unapprove = async () => { const r = await post({ action: "unapprove" }); if (r.ok) { setStatus("draft"); router.refresh(); } else setErr(r.error ?? "Could not withdraw"); };
  return { inputs, set, load, setInputs, typed, untype, result, status, saved, savedAt, saveNow, err, approve, unapprove, blank: a.blank, clear: async () => {
    // start again: the saved costing is thrown away and the sheet is filled from the enquiry and its drawings again
    pending.current = null;
    const r = await post({ action: "reset" });
    if (r.ok) window.location.href = `/enquiries/${props.enquiryId}/costing?${props.rollId ? `roll=${props.rollId}&` : ""}${props.clean ? "view=clean" : ""}`; else setErr(r.error ?? "Could not start again");
  } };
}

const HEADER = ["client", "contact", "enquiryNo", "salesManager", "drawingNo"] as const;
function pickHeader<I extends object>(p: I): Partial<I> { const o: Record<string, unknown> = {}; for (const k of HEADER) if (k in p) o[k] = (p as Record<string, unknown>)[k]; return o as Partial<I>; }

export function useDark(): [boolean, () => void] {
  const [d, setD] = useState(false);
  useEffect(() => { setD(localStorage.getItem("cd-dark") === "1"); }, []);
  return [d, () => { const n = !d; setD(n); localStorage.setItem("cd-dark", n ? "1" : "0"); }];
}

/** The strip above the dashboard: which roller line, saved state, approval, and the Make quotation button that only unlocks once the MD has approved. */
export function CostBar({ p, status, saved, savedAt, onSave, err, total, onApprove, onUnapprove, onClear, dark, onDark }: {
  p: BarProps; status: "draft" | "approved" | "none"; saved: "idle" | "saving" | "saved" | "error"; savedAt?: string; onSave?: () => unknown; err: string; total: number | null;
  onApprove: () => void; onUnapprove: () => void; onClear: () => void; dark: boolean; onDark: () => void;
}) {
  const approved = status === "approved";
  const vq = p.clean ? "&view=clean" : "";
  const other = `/enquiries/${p.enquiryId}/costing?${p.rollId ? `roll=${p.rollId}` : ""}${p.clean ? "" : `${p.rollId ? "&" : ""}view=clean`}`;
  return (
    <>
    {p.rolls.length > 1 ? (
      <div className="bar" style={{ borderWidth: 2, borderColor: "#1b2130", alignItems: "stretch" }}>
        <b style={{ alignSelf: "center" }}>{p.rolls.length} roller lines to cost and quote</b>
        {p.rolls.map((r, i) => (
          <span key={r.id} style={{ display: "inline-flex", gap: 4 }}>
          <a href={`/enquiries/${p.enquiryId}/costing?roll=${r.id}${vq}`} title={r.label}
            style={{ textDecoration: "none", border: r.id === p.rollId ? "2px solid #1b2130" : "1px solid var(--line)", borderRadius: 6, padding: "3px 9px", background: r.id === p.rollId ? "#1b2130" : r.status === "approved" ? "#cdebdc" : r.status === "draft" ? "#fdecc4" : "#fff", color: r.id === p.rollId ? "#fff" : "#111", fontWeight: 700, fontSize: 11.5 }}>
            {i + 1}. {r.short}{r.status === "approved" ? " ✓" : r.status === "draft" ? " ·" : ""}
          </a>
          <RemoveLine enquiryId={p.enquiryId} rollId={r.id} name={`${i + 1}. ${r.short}`} current={r.id === p.rollId} />
          </span>
        ))}
        <span style={{ flex: 1 }} />
        <Link href={`/enquiries/${p.enquiryId}/costing/summary`} className="btn" style={{ alignSelf: "center" }}>All lines · summary</Link>
      </div>
    ) : null}
    <div className="bar">
      <Link href={`/enquiries/${p.enquiryId}`} className="btn">← Enquiry</Link>
      <Link href="/costing/dashboard-rules" className="btn" title="Every rule the costing dashboards follow">Rules</Link>
      {p.canSwitchView ? <Link href={other} className="btn" title={p.clean ? "The detailed sheet with every table and formula" : "The same costing, laid out cleanly (works on a phone)"}>{p.clean ? "Detailed sheet" : "Clean view"}</Link> : null}
      {approved ? <span className="pill ok">Approved by {p.approvedBy ?? "MD"}{p.approvedAtTxt ? " · " + p.approvedAtTxt : ""}</span> : null}
      <span style={{ color: "var(--mut)" }}>{saved === "saving" ? "Saving…" : saved === "saved" ? `Saved ✓${savedAt ? " " + savedAt : ""}` : saved === "error" ? "Not saved" : "Not saved yet"}</span>
      {onSave ? <button className="btn" onClick={onSave} disabled={saved === "saving"} title="Saves this costing now (it also saves by itself after every change)">Save costing</button> : null}
      {p.rolls.length > 1 && onSave ? (
        <button className="btn go" disabled={saved === "saving"} title="Saves this line and opens the next line that still needs attention"
          onClick={async () => {
            if ((await onSave()) === false) return;
            const i = p.rolls.findIndex((r) => r.id === p.rollId);
            const order = [...p.rolls.slice(i + 1), ...p.rolls.slice(0, Math.max(i, 0))];
            const next = order.find((r) => r.need);
            window.location.href = next ? `/enquiries/${p.enquiryId}/costing?roll=${next.id}${vq}` : `/enquiries/${p.enquiryId}/costing/summary`;
          }}>Save & next line →</button>
      ) : null}
      {err ? <span style={{ color: "var(--red)", fontWeight: 700 }}>{err}</span> : null}
      <span style={{ flex: 1 }} />
      <SendToMd enquiryId={p.enquiryId} disabled={total == null} onSave={onSave} />
      {approved
        ? (p.canApprove ? <button className="btn go" onClick={onUnapprove}>Withdraw approval</button> : null)
        : (p.canApprove ? (
          <button className="btn go" disabled={total == null} title={total == null ? "The total is still NA: fill the red items first" : "Record that the costing is approved (by whoever is logged in)"} onClick={() => onApprove()}>Mark as approved</button>) : null)}
      <Link href={`/enquiries/${p.enquiryId}/quote`} className="btn go">Make quotation</Link>
      <button className="btn go" onClick={() => { if (window.confirm("Start this costing again? What you typed is cleared and the sheet is filled from the enquiry and its drawings again.")) onClear(); }}>↺ Start again from the enquiry</button>
    </div>
    </>
  );
}
