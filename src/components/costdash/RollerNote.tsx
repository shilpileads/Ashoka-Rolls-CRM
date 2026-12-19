"use client";
import { useEffect, useState } from "react";

/** Two or three lines about the roller on this sheet: what it is and what it is normally made of. Suggested from our rules and a web search, so it says so; asked once per roller and size. */
export default function RollerNote({ roller, coating, dia, fl, metal }: { roller: string; coating: string; dia: number | null; fl: number | null; metal: string }) {
  const [note, setNote] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "err">("idle");
  const load = async (fresh = false) => {
    if (roller.trim().length < 3) { setNote(""); return; }
    setState("busy");
    try {
      const q = new URLSearchParams({ roller, coating, metal, ...(dia ? { dia: String(dia) } : {}), ...(fl ? { fl: String(fl) } : {}), ...(fresh ? { fresh: "1" } : {}) });
      const r = await fetch(`/api/roller-note?${q}`); const j = (await r.json()) as { note?: string; error?: string };
      if (!r.ok || !j.note) throw new Error(j.error ?? "failed");
      setNote(j.note); setState("idle");
    } catch { setState("err"); }
  };
  useEffect(() => { const t = setTimeout(() => load(), 600); return () => clearTimeout(t); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [roller, coating, dia, fl, metal]);
  if (roller.trim().length < 3) return null;
  return (
    <div style={{ margin: "0 0 8px", padding: "6px 10px", border: "1px solid var(--line)", borderLeft: "4px solid var(--hd)", borderRadius: 6, background: "var(--card)", fontSize: 12.5, lineHeight: 1.45 }}>
      <div style={{ display: "flex", gap: 8, alignItems: "baseline", marginBottom: 2 }}>
        <b style={{ fontSize: 11, letterSpacing: ".05em", textTransform: "uppercase", color: "var(--mut)" }}>About this roller</b>
        <span style={{ fontSize: 10.5, color: "var(--mut)" }}>suggested from our rules and a web search: please check</span>
        <button type="button" onClick={() => load(true)} disabled={state === "busy"} style={{ marginLeft: "auto", fontSize: 11, textDecoration: "underline", background: "none", border: 0, cursor: "pointer", color: "var(--mut)" }}>{state === "busy" ? "reading…" : "refresh"}</button>
      </div>
      {state === "busy" && !note ? <div style={{ color: "var(--mut)" }}>Reading up on this roller…</div> : null}
      {state === "err" && !note ? <div style={{ color: "var(--mut)" }}>Could not get a note just now. Press refresh to try again.</div> : null}
      {note ? note.split("\n").map((l, k) => <div key={k}>{l}</div>) : null}
    </div>
  );
}
