"use client";
import { useEffect, useRef, useState } from "react";
import Link from "@/components/NoPrefetchLink";
import { btnCls } from "@/components/ui";

interface Trace { sql: string; rows: Record<string, unknown>[]; error?: string; truncated?: boolean }
interface Turn { role: "user" | "assistant"; content: string; traces?: Trace[]; files?: { name: string; path: string }[] }

const EXAMPLES = [
  "How many enquiries did we get this financial year, and how many became orders?",
  "Which quotations are waiting for approval?",
  "Top 10 clients by order value, last 12 months",
  "Show Ahmedabad jobwork recoating enquiries still without a quotation",
];

function inline(text: string, key: string) {
  const parts: React.ReactNode[] = [];
  const rx = /\[([^\]]+)\]\((\/[^)\s]*)\)|\*\*([^*]+)\*\*/g;
  let last = 0, m: RegExpExecArray | null, i = 0;
  while ((m = rx.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    if (m[2]) parts.push(<Link key={`${key}-${i++}`} href={m[2]} className="font-medium text-red-700 hover:underline">{m[1]}</Link>);
    else parts.push(<b key={`${key}-${i++}`}>{m[3]}</b>);
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function Rich({ text }: { text: string }) {
  const lines = text.split("\n");
  const out: React.ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim().startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
        i++;
      }
      i--;
      out.push(
        <div key={`t${i}`} className="my-2 overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead><tr>{rows[0]?.map((c, j) => <th key={j} className="border-b border-stone-200 px-2 py-1 text-left text-xs font-semibold text-stone-600">{inline(c, `h${j}`)}</th>)}</tr></thead>
            <tbody>{rows.slice(1).map((r, ri) => <tr key={ri}>{r.map((c, j) => <td key={j} className="border-b border-stone-100 px-2 py-1">{inline(c, `c${ri}-${j}`)}</td>)}</tr>)}</tbody>
          </table>
        </div>,
      );
    } else if (lines[i].trim() === "") {
      out.push(<div key={`s${i}`} className="h-2" />);
    } else {
      out.push(<p key={`p${i}`}>{inline(lines[i], `l${i}`)}</p>);
    }
  }
  return <div className="space-y-0.5 text-sm leading-relaxed">{out}</div>;
}

export default function ChatBox({ compact = false, page = "" }: { compact?: boolean; page?: string }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [files, setFiles] = useState<{ name: string; path: string }[]>([]);
  const [up, setUp] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const pick = useRef<HTMLInputElement>(null);

  useEffect(() => { fetch("/api/chat").then((r) => r.json()).then((j) => setConfigured(!!j.configured)).catch(() => setConfigured(false)); }, []);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth" }); }, [turns, busy]);

  const send = async (text: string) => {
    const q = text.trim();
    if (!q || busy) return;
    const sent = files;
    const next: Turn[] = [...turns, { role: "user", content: q, files: sent.length ? sent : undefined }];
    setTurns(next); setInput(""); setFiles([]); setBusy(true);
    try {
      const r = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ page, messages: next.map((t) => ({ role: t.role, content: t.content, files: t.files })) }) });
      const j = await r.json();
      setTurns([...next, { role: "assistant", content: r.ok ? j.answer : `⚠️ ${j.error}`, traces: r.ok ? j.traces : undefined }]);
    } catch (e) {
      setTurns([...next, { role: "assistant", content: `⚠️ ${(e as Error).message}` }]);
    } finally { setBusy(false); }
  };

  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    setUp(true);
    try {
      const fd = new FormData();
      for (const f of Array.from(list).slice(0, 3)) fd.append("files", f);
      const j = await (await fetch("/api/draft/upload", { method: "POST", body: fd })).json();
      if (j.files) setFiles((p) => [...p, ...(j.files as { name: string; path: string }[])].slice(0, 3));
    } finally { setUp(false); if (pick.current) pick.current.value = ""; }
  };

  return (
    <div className={`flex flex-col bg-white ${compact ? "h-full" : "h-[calc(100vh-11rem)] min-h-[420px] rounded-xl border border-stone-200 shadow-sm"}`}>
      {configured === false && (
        <div className="m-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">
          The assistant isn&apos;t connected yet. Add your API key to <code>C:\AshokaRolls\app\.env.local</code> (the line <code>ANTHROPIC_API_KEY=</code>) and restart the app.
        </div>
      )}
      <div className="flex-1 space-y-4 overflow-y-auto p-4">
        {turns.length === 0 && (
          <div>
            <p className="mb-3 text-sm text-stone-600">Ask anything: your data (enquiries, quotations, clients), a drawing or document you attach, an email to write, a translation. I know what Ashoka makes{page ? " and which page you are on" : ""}.</p>
            <div className="flex flex-wrap gap-2">
              {(compact ? EXAMPLES.slice(0, 2) : EXAMPLES).map((e) => <button key={e} onClick={() => send(e)} className="rounded-full border border-stone-200 px-3 py-1.5 text-left text-xs hover:border-red-300 hover:bg-red-50">{e}</button>)}
            </div>
          </div>
        )}
        {turns.map((t, i) => (
          <div key={i} className={t.role === "user" ? "flex justify-end" : ""}>
            <div className={t.role === "user" ? "max-w-[85%] rounded-2xl bg-red-600 px-4 py-2 text-sm text-white" : "max-w-full"}>
              {t.role === "user" ? t.content : <Rich text={t.content} />}
              {t.files && t.files.length > 0 && <div className="mt-1 text-[11px] opacity-80">📎 {t.files.map((f) => f.name).join(", ")}</div>}
              {t.traces && t.traces.length > 0 && (
                <details className="mt-2 text-xs text-stone-500">
                  <summary className="cursor-pointer">How I got this ({t.traces.length} lookup{t.traces.length > 1 ? "s" : ""})</summary>
                  {t.traces.map((tr, j) => (
                    <div key={j} className="mt-2 rounded-md bg-stone-50 p-2">
                      <pre className="whitespace-pre-wrap break-words font-mono text-[11px]">{tr.sql}</pre>
                      {tr.error ? <div className="mt-1 text-red-600">{tr.error}</div> : <div className="mt-1">{tr.rows.length}{tr.truncated ? "+" : ""} row(s)</div>}
                    </div>
                  ))}
                </details>
              )}
            </div>
          </div>
        ))}
        {busy && <div className="text-sm text-stone-400">Looking it up…</div>}
        <div ref={endRef} />
      </div>
      {(files.length > 0 || up) && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-stone-200 px-3 pt-2 text-xs">
          {files.map((f, i) => <span key={i} className="rounded-full bg-stone-100 px-2 py-0.5">📎 {f.name} <button type="button" onClick={() => setFiles(files.filter((_, j) => j !== i))} className="ml-1 text-stone-500 hover:text-red-700">×</button></span>)}
          {up && <span className="text-stone-400">Adding…</span>}
        </div>
      )}
      <form onSubmit={(e) => { e.preventDefault(); send(input); }} className="flex gap-2 border-t border-stone-200 p-3">
        <input ref={pick} type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.gif" className="hidden" onChange={(e) => void upload(e.target.files)} />
        <button type="button" onClick={() => pick.current?.click()} title="Attach a drawing, PDF or picture" className="rounded-md border border-stone-300 px-2.5 text-base hover:bg-stone-50">📎</button>
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="Ask anything…"
          className="min-w-0 flex-1 rounded-md border border-stone-300 px-3 py-2 text-sm focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500" />
        <button className={btnCls} disabled={busy || !input.trim()}>Ask</button>
      </form>
    </div>
  );
}
