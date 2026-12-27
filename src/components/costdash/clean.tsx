"use client";
import { Fragment, type ReactNode } from "react";
import { fmt } from "@/lib/costDash/format";
import { CompanyField, DateField, KindField, ManagerField, type EnqEdit } from "./EnqEdit";

/** One labelled box of the clean sheet: label above, the box below. Wraps to one column on a phone. */
export function F({ l, tip, children, wide, rule }: { l: ReactNode; tip?: string; children: ReactNode; wide?: boolean; rule?: string }) {
  return <label className={`fl${wide ? " wide" : ""}`} title={tip}><span>{l}</span>{children}{rule ? <small className="fr">{rule}</small> : null}</label>;
}
export const Fields = ({ children }: { children: ReactNode }) => <div className="ff">{children}</div>;

/** A numbered cost section: the section's cost sits in its header so the sheet reads top to bottom as a sum. */
export function Sec({ id, n, title, cost, costs, hint, showHint, off, offNote, children }: { costs?: { title: string; value: string; now: boolean }[]; showHint?: boolean; id?: string; n?: string; title: string; cost?: number | string | null; hint?: string; off?: boolean; offNote?: string; children?: ReactNode }) {
  const c = cost === undefined ? undefined : cost == null ? "NA" : typeof cost === "number" ? "Rs " + fmt(Math.round(cost)) : cost;
  return (
    <section id={id} className={`sec${off ? " off" : ""}`}>
      <header><span className="n">{n ?? ""}</span><h3>{title}</h3>{costs && !off
        // one total for each costing, side by side (the one on the sheet now in yellow)
        ? costs.map((x) => <span key={x.title} style={{ textAlign: "right", marginLeft: 18, color: x.now ? "#fde68a" : "#fff" }}><small style={{ display: "block", fontSize: 9.5, letterSpacing: ".06em", textTransform: "uppercase", opacity: 0.85 }}>{x.title}</small><b>{x.value}</b></span>)
        : c !== undefined ? <b className={c === "NA" ? "miss" : ""}>{c}</b> : null}</header>
      {off ? <div className="sb"><div className="hint">{offNote ?? "Not needed for this job."}</div></div> : <div className="sb">{hint && showHint ? <RuleLines text={hint} /> : null}{children}</div>}
    </section>
  );
}

/** The workflow of the costing, visible: each step done, still to do, or not needed; a click jumps to that section; and what to fill next. */
export function Stepper({ steps, next }: { steps: { id: string; label: string; state: "done" | "todo" | "skip" }[]; next?: string }) {
  const cur = steps.findIndex((x) => x.state === "todo");
  const go = (id: string) => { document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }); };
  return (
    <div className="stp">
      <ol>
        {steps.map((st, k) => (
          <li key={st.id}>
            <button type="button" onClick={() => go(st.id)} className={`${st.state}${k === cur ? " cur" : ""}`} title={st.state === "skip" ? "Not needed for this roller" : st.state === "done" ? "Filled" : "Still to fill"}>
              <b>{k + 1}</b> {st.label}{st.state === "done" ? " ✓" : st.state === "skip" ? " · not needed" : ""}
            </button>
          </li>
        ))}
      </ol>
      <div className={`nx${next ? "" : " ok"}`}>{next ? <>Next to fill: <b>{next}</b></> : "Every step is filled."}</div>
    </div>
  );
}

/** The rule used in a section, one item per row: the item on the left, its formula beside it (each line is "Item: formula" or "Item = formula"). */
export function RuleLines({ text }: { text: string }) {
  const rows = text.split("\n").map((x) => x.trim()).filter(Boolean).map((ln) => { const m = /^([^:=]{1,32}?)\s*[:=]\s*(.*)$/.exec(ln); return m ? { a: m[1].trim(), b: m[2] } : { a: "", b: ln }; });
  return (
    <div className="rl">
      {rows.map((r, k) => (r.a ? <Fragment key={k}><span className="a">{r.a}</span><span className="b">{r.b}</span></Fragment> : <span key={k} className="b w">{r.b}</span>))}
    </div>
  );
}

/** The table behind a section, closed until wanted: says which row is in use, opens to show every row so another can be chosen. */
export function Pickable({ title, using, children, note, link }: { title: string; using: ReactNode; children: ReactNode; note?: ReactNode; link?: string }) {
  return (
    <details className="pk">
      <summary><span>{title}</span><em>{using}</em><u>{link ?? "see table / change"}</u></summary>
      {note ? <div className="e">{note}</div> : null}
      {children}
    </details>
  );
}

/** Things still missing or to confirm, in plain words, at the top of the sheet. */
export function CheckThese({ missing, conf }: { missing: { item: string; ask: string }[]; conf?: string[] }) {
  if (!missing.length && !(conf ?? []).length) return <div className="chk ok">Nothing missing. Every value below is filled.</div>;
  return (
    <div className="chk">
      <b>Check these</b>
      <ul>
        {missing.map((m, k) => <li key={k} className="bad"><b>{m.item}</b> — ask: {m.ask}</li>)}
        {(conf ?? []).map((m, k) => <li key={"c" + k}>{m}</li>)}
      </ul>
    </div>
  );
}

/** The one header of the clean sheet: who it is for, the total and approval on the top line; contact, date, sales manager and the drawing on one compact line below. */
export function CleanHead({ totals, company, clientKind, work, total, totalNote, approvedBy, approvedAt, contact, onContact, date, manager, drawings, enquiryId, edit, otherLines, children }: {
  totals?: { title: string; sub: string; price: number | null; costing: number | null; now: boolean }[];
  company: string; clientKind?: string; work: string; total: number | null; totalNote?: string; approvedBy: string | null; approvedAt: string | null;
  contact: string; onContact: (v: string) => void; date: string; manager: string; drawings: { name: string; href: string; key?: string }[]; enquiryId?: number; edit?: EnqEdit; otherLines: string[]; children?: ReactNode;
}) {
  const cell = (label: string, body: ReactNode) => <div className="hc"><small>{label}</small>{body}</div>;
  return (
    <div className="chd">
      <div className="ht">
        <div className="hn">
          <span className={`co${company.trim() ? "" : " miss"}`}>{company.trim() || "Company name: NA"}</span>
          {clientKind ? <span className={`tag ${/^client/i.test(clientKind) ? "cl" : "ld"}`}>{clientKind}</span> : null}
          <span className="tag wk">{work}</span>
        </div>
        <div className="hp">
          {totals ? totals.map((t) => (
            <div key={t.title} className="tt2" style={{ color: t.now ? "#fde68a" : undefined, paddingLeft: 14, borderLeft: "1px solid rgba(255,255,255,.3)" }}>
              <small>{t.title} · {t.sub}</small>
              <b className={t.price == null ? "miss" : ""}>{t.price == null ? "NA" : "Rs " + fmt(Math.round(t.price))}</b>
              <small>price · costing {t.costing == null ? "NA" : "Rs " + fmt(Math.round(t.costing))}</small>
            </div>
          )) : <div className="tt2"><small>Total, one roller</small><b className={total == null ? "miss" : ""}>{total == null ? "NA" : "Rs " + fmt(Math.round(total))}</b>{totalNote ? <small>{totalNote}</small> : null}</div>}
          <span className={`pill ${approvedBy ? "ok" : "draft"}`}>{approvedBy ? `Approved by ${approvedBy}${approvedAt ? " · " + approvedAt : ""}` : "Not approved yet"}</span>
        </div>
      </div>
      <div className="hb">
        <div className="hl">
          <div className="hh cl">Client and enquiry</div>
          <div className="ff">
            <F l="Company" tip="Type to change: companies already in the app show up">{enquiryId && edit ? <CompanyField enquiryId={enquiryId} name={company} /> : <div className={`rob${company.trim() ? "" : " miss"}`}>{company.trim() || "NA"}</div>}</F>
            <F l="Client / lead" tip="A client is a company in Tally">{enquiryId && edit && clientKind ? <KindField enquiryId={enquiryId} kind={clientKind} /> : <div className="rob">{clientKind || "—"}</div>}</F>
            <F l="Location / contact" tip="Type here if it is missing or wrong"><input type="text" list="cd-contacts" autoComplete="off" value={contact} placeholder="pick or type" className={contact.trim() ? "" : "miss"} onChange={(e) => onContact(e.target.value)} /></F>
            <F l="Sales manager">{enquiryId && edit ? <ManagerField enquiryId={enquiryId} edit={edit} /> : <div className={`rob${manager.trim() ? "" : " miss"}`}>{manager.trim() || "NA"}</div>}</F>
            <F l="Enquiry date">{enquiryId && edit ? <DateField enquiryId={enquiryId} edit={edit} /> : <div className={`rob${date.trim() ? "" : " miss"}`}>{date.trim() || "NA"}</div>}</F>
            <F l="Drawing">{drawings.length
              ? <div className="rob dl">{drawings.slice(0, 4).map((d, k) => <span key={k} className="dw"><a href={d.href} target="_blank" rel="noreferrer" title={d.name}>{drawings.length > 1 ? `${k + 1}. ` : ""}{d.name.length > 26 ? d.name.slice(0, 24) + "…" : d.name} ↗</a>{enquiryId && d.key ? <button type="button" className="dx" title="Not a drawing (a logo, our own quotation): take it off this list. The file is kept." onClick={async () => { await fetch("/api/costing/hide-drawing", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enquiryId, key: d.key }) }); window.location.reload(); }}>✕</button> : null}</span>)}</div>
              : <div className="rob nd">No drawing</div>}</F>
          </div>
        </div>
        <div className="hrr">
          <div className="hh rl">Roller details</div>
          {children}
        </div>
      </div>
      {otherLines.length ? <div className="ho">Other roller lines on this enquiry: {otherLines.join("  ·  ")}</div> : null}
    </div>
  );
}

/** On a phone: the total and the two main buttons stay at the bottom of the screen. */
export function Dock({ total, totalNote, approved, canApprove, canOk, onApprove, enquiryId, hideQuote }: { total: number | null; totalNote?: string; approved: boolean; canApprove: boolean; canOk: boolean; onApprove: () => void; enquiryId: number; hideQuote?: boolean }) {
  return (
    <div className="dock">
      <div className="dt"><small>Total, one roller</small><b className={total == null ? "miss" : ""}>{total == null ? "NA" : "Rs " + fmt(Math.round(total))}</b>{totalNote ? <small>{totalNote}</small> : null}</div>
      {approved ? <span className="pill ok">Approved</span>
        : canApprove ? <button className="btn go" disabled={!canOk} onClick={onApprove}>Approve</button> : null}
      {hideQuote ? null : <a className="btn go" href={`/enquiries/${enquiryId}/quote`}>Quotation</a>}
    </div>
  );
}
