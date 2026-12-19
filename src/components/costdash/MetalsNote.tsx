"use client";
import { useEffect, useState } from "react";

/** Two lines under the metals: what this roller's shell, hub / flange and shaft are normally made of, and whether the sheet's choice agrees. Suggested from the details and a web search, so it says so. */
export default function MetalsNote({ roller, coating, dia, fl, pipe, hub, shaft, why, thk }: { roller: string; coating: string; dia: number | null; fl: number | null; pipe: string; hub: string; shaft: string; why: string; thk: number | null }) {
  const [note, setNote] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "err">("idle");
  const load = async (fresh = false) => {
    if (roller.trim().length < 3) { setNote(""); return; }
    setState("busy");
    try {
      const q = new URLSearchParams({ roller, coating, pipe, hub, shaft, why, ...(dia ? { dia: String(dia) } : {}), ...(fl ? { fl: String(fl) } : {}), ...(thk ? { thk: String(thk) } : {}), ...(fresh ? { fresh: "1" } : {}) });
      const r = await fetch(`/api/metals-note?${q}`); const j = (await r.json()) as { note?: string; error?: string };
      if (!r.ok || !j.note) throw new Error(j.error ?? "failed");
      setNote(j.note); setState("idle");
    } catch { setState("err"); }
  };
  useEffect(() => { const t = setTimeout(() => load(), 900); return () => clearTimeout(t); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [roller, coating, dia, fl, pipe, hub, shaft, why, thk]);
  if (roller.trim().length < 3) return null;
  return (
    <details className="pk">
      <summary><span>Usual metals for this roller</span><em>{state === "busy" && !note ? "checking…" : state === "err" && !note ? "not available just now" : ""}</em><u>see reason</u></summary>
      <div className="mnote">
        {note ? note.split("\n").map((l, k) => <div key={k}>{l}</div>) : <div style={{ color: "var(--mut)" }}>{state === "err" ? "Could not get a note just now." : "Checking the usual metals for this roller…"}</div>}
        <div className="mn2">suggested from the details and a web search: please check · <button type="button" onClick={() => load(true)} disabled={state === "busy"}>{state === "busy" ? "reading…" : "refresh"}</button></div>
      </div>
    </details>
  );
}
