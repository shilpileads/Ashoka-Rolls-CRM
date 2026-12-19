"use client";
import { useEffect, useRef, useState } from "react";

interface Msg { role: "user" | "assistant"; text: string }

/**
 * The email message, as one block: the message, the company signature that goes with it, and under it a real chat ("make it shorter", "what did I say about delivery?", "add that it is ready in 3 weeks").
 * The chat answers in words and changes the message when asked. You can also type in the message directly.
 */
export default function MailBody({ quoteId, initial }: { quoteId: number; initial: string }) {
  const [body, setBody] = useState(initial);
  const [chat, setChat] = useState<Msg[]>([]);
  const [ask, setAsk] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [undo, setUndo] = useState<string[]>([]);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [chat, busy]);

  const send = async (text: string) => {
    const t = text.trim();
    if (!t || busy) return;
    const next: Msg[] = [...chat, { role: "user", text: t }];
    setChat(next); setAsk(""); setBusy(true); setErr("");
    try {
      const r = await fetch("/api/quote-mail", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ quoteId, current: body, history: next }) });
      const j = await r.json();
      if (!r.ok || j.error) { setErr(j.error ?? "Could not do that."); return; }
      setChat([...next, { role: "assistant", text: j.reply + (j.body ? "" : "") }]);
      if (j.body) { setUndo((u) => [...u, body]); setBody(j.body); }
    } catch { setErr("Could not reach the app."); } finally { setBusy(false); }
  };

  return (
    <div className="overflow-hidden rounded-lg border border-stone-400 bg-white">
      <textarea name="body" value={body} onChange={(e) => setBody(e.target.value)} rows={12} className="block w-full resize-y border-0 bg-white px-3 py-2 text-[14px] text-stone-950 focus:outline-none" />
      <div className="border-t border-stone-200 p-2 text-[12px] leading-snug" style={{ background: "#f2fcee", fontFamily: "verdana, sans-serif" }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/mail-logo.png" alt="Ashoka Rolls" width={200} height={48} className="mb-1" />
        <div><b>Ashoka Rolls LLP</b> · www.ashokarolls.com</div>
        <div><b><u>Works (Unit-1)</u> :-</b> Block no. 304, Village-Chandana, Kheda- Dhola Road, Distt. - Kheda 387560 (Gujarat)</div>
        <div><b><u>Head Office cum Works (Unit-2)</u> :-</b> Plot No. 11, Site-2, Loni Road Industrial Area, Mohan Nagar, Ghaziabad-201007 (UP)</div>
      </div>
      <div className="border-t border-stone-300 bg-stone-50 p-2.5 text-stone-950">
        <div className="mb-1 flex items-center gap-3 text-[11px] font-bold uppercase tracking-wide text-stone-700">
          <span>Chat about this mail</span>
          {undo.length > 0 && <button type="button" onClick={() => { setBody(undo[undo.length - 1]); setUndo((u) => u.slice(0, -1)); }} className="normal-case tracking-normal underline hover:text-red-700">Undo last change</button>}
          <button type="button" disabled={busy} onClick={() => void send("Write the whole mail again from scratch from the quotation.")} className="normal-case tracking-normal underline hover:text-red-700 disabled:opacity-40">Write it fresh</button>
        </div>
        {chat.length > 0 && (
          <div className="mb-2 max-h-48 space-y-1.5 overflow-y-auto text-[13.5px]">
            {chat.map((m, i) => (
              <div key={i} className={m.role === "user" ? "flex justify-end" : ""}>
                <div className={`max-w-[85%] rounded-xl px-3 py-1.5 ${m.role === "user" ? "bg-stone-900 text-white" : "border border-stone-300 bg-white text-stone-950"}`}>{m.text}</div>
              </div>
            ))}
            {busy && <div className="text-[13px] text-stone-700">Working…</div>}
            <div ref={end} />
          </div>
        )}
        <div className="flex items-center gap-2">
          <input value={ask} onChange={(e) => setAsk(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void send(ask); } }}
            placeholder="Tell me what the mail should say, or what to change: keep it short · add that delivery is 3 weeks · remove the last line"
            className="min-w-0 flex-1 rounded-md border border-stone-400 bg-white px-3 py-1.5 text-[13.5px] text-stone-950" />
          <button type="button" disabled={busy || !ask.trim()} onClick={() => void send(ask)} className="rounded-md bg-red-600 px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-red-700 disabled:opacity-40">Send</button>
        </div>
        {err && <div className="mt-1 text-[13px] font-semibold text-red-700">{err}</div>}
      </div>
    </div>
  );
}
