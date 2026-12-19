"use client";
import type { ReactNode } from "react";
import { fmt } from "@/lib/costDash/format";

/** The top of a costing dashboard: who it is for and what it is, in one glance (for the person approving it), with the total and the approval state. */
export default function CostSummary({ company, clientKind, contact, manager, work, roller, otherLines, date, total, totalNote, approvedBy, approvedAt }: {
  company: string; clientKind?: string; contact: string; manager: string; work: string; roller: string; otherLines: string[]; date: string;
  total: number | null; totalNote?: string; approvedBy: string | null; approvedAt: string | null;
}) {
  const cell = (label: string, v: ReactNode, bad?: boolean) => (
    <div style={{ minWidth: 0 }}>
      <div style={{ fontSize: 10.5, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase", color: "var(--mut)" }}>{label}</div>
      <div className={bad ? "miss" : ""} style={{ fontSize: 15, fontWeight: 700, padding: bad ? "1px 6px" : 0, borderRadius: 4, display: bad ? "inline-block" : "block" }}>{bad ? "NA" : v}</div>
    </div>
  );
  return (
    <div className="card" style={{ marginBottom: 8, borderWidth: 2, borderColor: "var(--hd)" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 12, padding: "8px 12px", background: "var(--hd)", color: "#fff" }}>
        <div style={{ flex: 1, minWidth: 220, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ font: "700 22px Georgia, serif" }} className={company.trim() ? "" : "miss"}>{company.trim() || "Company name: NA"}</span>
          {clientKind ? <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: ".06em", textTransform: "uppercase", padding: "3px 10px", borderRadius: 6, background: /^client/i.test(clientKind) ? "#c8f1dc" : "#d6e8fb", color: /^client/i.test(clientKind) ? "#0b5a3c" : "#0b4a83" }}>{clientKind}</span> : null}
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 10.5, letterSpacing: ".06em", textTransform: "uppercase", opacity: .8 }}>Total cost, one roller</div>
          <div style={{ font: "700 26px Georgia, serif", color: total == null ? "#ffb4ab" : "#fff" }}>{total == null ? "NA" : "Rs " + fmt(Math.round(total))}</div>
          {totalNote ? <div style={{ fontSize: 12, fontWeight: 700 }}>{totalNote}</div> : null}
        </div>
        <div className={`pill ${approvedBy ? "ok" : "draft"}`} style={{ alignSelf: "center" }}>{approvedBy ? `Approved by ${approvedBy}${approvedAt ? " · " + approvedAt : ""}` : "Not approved yet"}</div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(200px,1fr))", gap: "8px 18px", padding: "8px 12px" }}>
        {cell("Sales manager", manager, !manager.trim())}
        {cell("Work type", work)}
        {cell("Roller", roller, !roller.trim())}
        {cell("Enquiry date", date, !date.trim())}
        {cell("Contact / city", contact, !contact.trim())}
      </div>
      {otherLines.length ? <div style={{ padding: "0 12px 8px", fontSize: 11.5, color: "var(--mut)" }}>Other roller lines on this enquiry: {otherLines.join("  ·  ")}</div> : null}
    </div>
  );
}
