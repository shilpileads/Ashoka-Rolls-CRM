"use client";
import { useEffect, useState } from "react";

/** A change the chat proposes. Nothing happens in the app until "Do it" is pressed; afterwards it can be undone. */
export default function ActionCard({ id, preview: pv }: { id: number; preview: string }) {
  const [status, setStatus] = useState<string>("pending");
  const [text, setText] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { fetch(`/api/chat/action?id=${id}`).then((r) => r.json()).then((j) => { if (j.status) setStatus(j.status); if (j.result) setText(j.result); }).catch(() => undefined); }, [id]);
  const go = async (decision: "do" | "cancel" | "undo") => {
    if (decision === "undo" && !window.confirm("Undo this change?")) return;
    setBusy(true);
    try {
      const j = await (await fetch("/api/chat/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, decision }) })).json();
      if (j.error) setText(`⚠️ ${j.error}`); else { setStatus(j.status); setText(j.text ?? ""); setLink(j.link ?? null); }
    } finally { setBusy(false); }
  };
  const done = status === "done", pending = status === "pending";
  return (
    <div className={`my-2 max-w-xl rounded-xl border-2 p-3 text-[13.5px] text-stone-900 ${done ? "border-emerald-600 bg-emerald-50" : pending ? "border-red-600 bg-white" : "border-stone-300 bg-stone-50"}`}>
      <div className="mb-1 text-[10px] font-bold uppercase tracking-wide text-stone-700">{pending ? "Ready to do - check it" : done ? "Done" : status === "undone" ? "Undone" : "Cancelled"}</div>
      <pre className="whitespace-pre-wrap font-sans">{pv}</pre>
      {text && <div className="mt-1 font-semibold">{text}{link && <a href={link} className="ml-2 underline hover:text-red-700">Open</a>}</div>}
      <div className="mt-2 flex gap-2">
        {pending && <button disabled={busy} onClick={() => void go("do")} className="rounded-lg bg-red-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">Do it</button>}
        {pending && <button disabled={busy} onClick={() => void go("cancel")} className="rounded-lg border border-stone-400 bg-white px-4 py-1.5 text-sm font-semibold text-stone-900 hover:bg-stone-100">Cancel</button>}
        {done && <button disabled={busy} onClick={() => void go("undo")} className="rounded-lg border border-stone-500 bg-white px-3 py-1 text-xs font-semibold text-stone-900 hover:border-red-700 hover:text-red-700">Undo</button>}
      </div>
    </div>
  );
}
