"use client";
import ActionCard from "@/components/ActionCard";
import { useCallback, useEffect, useRef, useState } from "react";

interface Thread { id: number; title: string; updated_at: string }
interface Source { title: string; url: string }
interface Trace { sql: string; rows: unknown[] | number; error?: string; card?: { id: number; preview: string } }
interface Turn { role: "user" | "assistant"; content: string; files?: { name: string; path: string }[] | null; sources?: Source[] | null; traces?: Trace[] | null; mode?: string | null }

const EXAMPLES = [
  "Which quotations are waiting for approval, and for how long?",
  "Research Tetra Gulf Group (Abu Dhabi): what do they make and would they buy rolls?",
  "Who are the main suppliers of felt rolls for tissue machines, and what do they charge?",
  "Write a polite reply asking a customer for roll size, coating and quantity",
  "Add a sales manager: Anjani, 9871986810",
  "Record an enquiry from Kailashidevi Pulps for 2 spare rolls (I'll tell you the sizes)",
];

function inline(text: string, key: string): React.ReactNode[] {
  const parts: React.ReactNode[] = [];
  const rx = /\[([^\]]+)\]\(([^)\s]+)\)|\*\*([^*]+)\*\*|`([^`]+)`|(https?:\/\/[^\s)<]+)/g;
  let last = 0, m: RegExpExecArray | null, i = 0;
  while ((m = rx.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    const k = `${key}-${i++}`;
    if (m[2]) parts.push(<a key={k} href={m[2]} target={m[2].startsWith("/") ? undefined : "_blank"} rel="noreferrer" className="font-medium text-red-700 underline-offset-2 hover:underline">{m[1]}</a>);
    else if (m[3]) parts.push(<b key={k}>{m[3]}</b>);
    else if (m[4]) parts.push(<code key={k} className="rounded bg-stone-100 px-1 text-[12.5px]">{m[4]}</code>);
    else parts.push(<a key={k} href={m[5]} target="_blank" rel="noreferrer" className="text-red-700 underline-offset-2 hover:underline">{m[5].replace(/^https?:\/\//, "").slice(0, 48)}</a>);
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts;
}

function Rich({ text }: { text: string }) {
  const lines = text.split("\n");
  const out: React.ReactNode[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], t = l.trim();
    if (t.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
        i++;
      }
      i--;
      out.push(<div key={`t${i}`} className="my-2 overflow-x-auto"><table className="min-w-full text-[13px]"><thead><tr>{rows[0]?.map((c, j) => <th key={j} className="border-b border-stone-300 px-2 py-1 text-left text-xs font-semibold text-stone-700">{inline(c, `h${j}`)}</th>)}</tr></thead><tbody>{rows.slice(1).map((r, ri) => <tr key={ri}>{r.map((c, j) => <td key={j} className="border-b border-stone-100 px-2 py-1 align-top">{inline(c, `c${ri}-${j}`)}</td>)}</tr>)}</tbody></table></div>);
    } else if (/^#{1,4}\s/.test(t)) {
      const lvl = t.match(/^#+/)![0].length;
      out.push(<div key={`h${i}`} className={`mt-3 font-semibold text-stone-900 ${lvl <= 2 ? "text-[16px]" : "text-[14.5px]"}`}>{inline(t.replace(/^#+\s*/, ""), `hh${i}`)}</div>);
    } else if (/^[-*•]\s+/.test(t)) {
      const items: string[] = [];
      while (i < lines.length && /^[-*•]\s+/.test(lines[i].trim())) { items.push(lines[i].trim().replace(/^[-*•]\s+/, "")); i++; }
      i--;
      out.push(<ul key={`u${i}`} className="my-1 list-disc space-y-0.5 pl-5">{items.map((x, j) => <li key={j}>{inline(x, `u${i}-${j}`)}</li>)}</ul>);
    } else if (/^\d+[.)]\s+/.test(t)) {
      const items: string[] = [];
      while (i < lines.length && /^\d+[.)]\s+/.test(lines[i].trim())) { items.push(lines[i].trim().replace(/^\d+[.)]\s+/, "")); i++; }
      i--;
      out.push(<ol key={`o${i}`} className="my-1 list-decimal space-y-0.5 pl-5">{items.map((x, j) => <li key={j}>{inline(x, `o${i}-${j}`)}</li>)}</ol>);
    } else if (/^-{3,}$/.test(t)) out.push(<hr key={`r${i}`} className="my-2 border-stone-200" />);
    else if (t === "") out.push(<div key={`s${i}`} className="h-2" />);
    else out.push(<p key={`p${i}`}>{inline(l, `l${i}`)}</p>);
  }
  return <div className="space-y-0.5 text-[14px] leading-relaxed text-stone-900">{out}</div>;
}

/** The whole of Claude in the app: live answers, the web and your own data as tools, saved conversations, a research mode, attachments. */
export default function ChatApp({ compact = false, seed = "" }: { compact?: boolean; seed?: string }) {
  const [threads, setThreads] = useState<Thread[]>([]);
  const [tid, setTid] = useState<number | null>(null);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [mode, setMode] = useState<"chat" | "research">("chat");
  const [files, setFiles] = useState<{ name: string; path: string }[]>([]);
  const [up, setUp] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const pick = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);

  const loadThreads = useCallback(() => fetch("/api/chat/threads").then((r) => r.json()).then((j) => setThreads(j.threads ?? [])).catch(() => undefined), []);
  useEffect(() => { void loadThreads(); fetch("/api/chat").then((r) => r.json()).then((j) => setConfigured(!!j.configured)).catch(() => setConfigured(false)); }, [loadThreads]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [turns, status]);

  const open = async (id: number) => {
    if (busy) return;
    setTid(id);
    const j = await (await fetch(`/api/chat/threads/${id}`)).json();
    setTurns((j.messages ?? []).map((m: Turn) => ({ role: m.role, content: m.content, files: m.files, sources: m.sources, traces: m.traces, mode: m.mode })));
  };
  const fresh = () => { if (busy) return; setTid(null); setTurns([]); setInput(""); setFiles([]); };
  const remove = async (id: number) => {
    if (!window.confirm("Delete this conversation?")) return;
    await fetch(`/api/chat/threads/${id}`, { method: "DELETE" });
    if (tid === id) fresh();
    void loadThreads();
  };

  const send = async (raw: string) => {
    const text = raw.trim();
    if (!text || busy) return;
    const sent = files;
    setTurns((p) => [...p, { role: "user", content: text, files: sent.length ? sent : null }, { role: "assistant", content: "", mode }]);
    setInput(""); setFiles([]); setBusy(true); setStatus(mode === "research" ? "Planning the research…" : "Thinking…");
    const ac = new AbortController(); abort.current = ac;
    const patch = (fn: (t: Turn) => Turn) => setTurns((p) => { const c = [...p]; c[c.length - 1] = fn(c[c.length - 1]); return c; });
    try {
      const res = await fetch("/api/chat/stream", { method: "POST", headers: { "content-type": "application/json" }, signal: ac.signal,
        body: JSON.stringify({ threadId: tid, text, files: sent, mode, page: `The user is on ${window.location.pathname}${window.location.search} (page title: ${document.title})` }) });
      if (!res.ok || !res.body) { const j = await res.json().catch(() => ({})); throw new Error(j.error ?? `Error ${res.status}`); }
      const reader = res.body.getReader(); const dec = new TextDecoder(); let buf = "";
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        let i: number;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const line = buf.slice(0, i).split("\n").find((l) => l.startsWith("data: ")); buf = buf.slice(i + 2);
          if (!line) continue;
          const ev = JSON.parse(line.slice(6)) as { t: string; d?: unknown; id?: number; sql?: string; rows?: number; error?: string };
          if (ev.t === "thread" && ev.id) setTid(ev.id);
          else if (ev.t === "text") { setStatus(""); patch((t) => ({ ...t, content: t.content + String(ev.d) })); }
          else if (ev.t === "status") setStatus(String(ev.d));
          else if (ev.t === "action") patch((t) => ({ ...t, traces: [...(t.traces ?? []), { sql: "", rows: 0, card: { id: Number(ev.id), preview: String((ev as { preview?: string }).preview ?? "") } }] }))
          else if (ev.t === "sql") patch((t) => ({ ...t, traces: [...(t.traces ?? []), { sql: ev.sql ?? "", rows: ev.rows ?? 0, error: ev.error }] }));
          else if (ev.t === "sources") patch((t) => ({ ...t, sources: ev.d as Source[] }));
          else if (ev.t === "error") patch((t) => ({ ...t, content: `${t.content}\n\n⚠️ ${String(ev.d)}` }));
        }
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") patch((t) => ({ ...t, content: `${t.content}\n\n⚠️ ${(e as Error).message}` }));
    } finally { setBusy(false); setStatus(""); abort.current = null; void loadThreads(); }
  };

  const seeded = useRef("");
  useEffect(() => { if (seed && seeded.current !== seed && !busy && configured) { seeded.current = seed; void send(seed); } }); // a page can open the chat with a first message already typed (e.g. "make a quotation for enquiry 5974")

  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    setUp(true);
    try {
      const fd = new FormData();
      for (const f of Array.from(list).slice(0, 4)) fd.append("files", f);
      const j = await (await fetch("/api/draft/upload", { method: "POST", body: fd })).json();
      if (j.files) setFiles((p) => [...p, ...(j.files as { name: string; path: string }[])].slice(0, 4));
    } finally { setUp(false); if (pick.current) pick.current.value = ""; }
  };

  return (
    <div className={compact ? "flex h-full overflow-hidden bg-white" : "flex h-[calc(100vh-9rem)] min-h-[480px] overflow-hidden rounded-2xl border border-stone-300 bg-white shadow-sm"}>
      <aside className={`${compact ? "hidden" : "hidden md:flex"} w-60 shrink-0 flex-col border-r border-stone-200 bg-stone-50`}>
        <button type="button" onClick={fresh} className="m-2 rounded-lg bg-stone-900 px-3 py-2 text-[13px] font-semibold text-white hover:bg-stone-700">+ New chat</button>
        <div className="min-h-0 flex-1 overflow-y-auto px-1.5 pb-2">
          {threads.length === 0 && <div className="px-2 py-3 text-[12px] text-stone-500">Your conversations will be kept here.</div>}
          {threads.map((t) => (
            <div key={t.id} className={`group mb-0.5 flex items-center rounded-lg px-2 py-1.5 text-[13px] ${tid === t.id ? "bg-white shadow-sm ring-1 ring-stone-300" : "hover:bg-stone-100"}`}>
              <button type="button" onClick={() => void open(t.id)} className="min-w-0 flex-1 truncate text-left text-stone-900" title={t.title}>{t.title}</button>
              <button type="button" onClick={() => void remove(t.id)} title="Delete" className="ml-1 hidden text-stone-400 hover:text-red-600 group-hover:block">×</button>
            </div>
          ))}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {configured === false && <div className="m-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800">The AI key is not set. Add ANTHROPIC_API_KEY to C:\AshokaRolls\app\.env.local and restart the app.</div>}
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {turns.length === 0 && (
            <div className="mx-auto mt-6 max-w-2xl">
              <div className="text-xl font-semibold text-stone-900">What can I help with?</div>
              <p className="mt-1 text-[13.5px] text-stone-600">Your own data (enquiries, quotations, clients, invoices), the whole web, drawings and documents you attach, emails and messages to write. Switch to <b>Research</b> for a thorough, sourced report.</p>
              <div className="mt-4 grid gap-2 sm:grid-cols-2">{EXAMPLES.map((e) => <button key={e} type="button" onClick={() => void send(e)} className="rounded-xl border border-stone-200 p-3 text-left text-[13px] text-stone-800 hover:border-red-300 hover:bg-red-50/40">{e}</button>)}</div>
            </div>
          )}
          {turns.map((t, i) => (
            <div key={i} className={t.role === "user" ? "flex justify-end" : ""}>
              {t.role === "user" ? (
                <div className="max-w-[80%] rounded-2xl bg-stone-900 px-4 py-2 text-[14px] text-white">{t.content}{t.files && t.files.length > 0 && <div className="mt-1 text-[11px] opacity-75">📎 {t.files.map((f) => f.name).join(", ")}</div>}</div>
              ) : (
                <div className="max-w-3xl">
                  {t.mode === "research" && <div className="mb-1 text-[10.5px] font-bold uppercase tracking-wide text-sky-700">Research</div>}
                  {t.content ? <Rich text={t.content} /> : null}
                  {busy && i === turns.length - 1 && <div className="mt-1 text-[13px] text-stone-500">{status || "…"}</div>}
                  {t.sources && t.sources.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5 text-[11.5px]">
                      <span className="text-stone-500">Sources:</span>
                      {t.sources.map((s, j) => <a key={j} href={s.url} target="_blank" rel="noreferrer" className="max-w-[16rem] truncate rounded-full border border-stone-300 bg-white px-2 py-0.5 text-sky-800 hover:border-sky-500" title={s.url}>{s.title || s.url}</a>)}
                    </div>
                  )}
                  {t.traces?.filter((x) => x.card).map((x) => <ActionCard key={x.card!.id} id={x.card!.id} preview={x.card!.preview} />)}
                  {t.traces && t.traces.filter((x) => !x.card).length > 0 && (
                    <details className="mt-2 text-xs text-stone-500"><summary className="cursor-pointer">Looked up in your data ({t.traces.filter((x) => !x.card).length})</summary>
                      {t.traces.filter((x) => !x.card).map((tr, j) => <div key={j} className="mt-1 rounded-md bg-stone-50 p-2"><pre className="whitespace-pre-wrap break-words font-mono text-[11px]">{tr.sql}</pre>{tr.error ? <div className="text-red-600">{tr.error}</div> : null}</div>)}
                    </details>
                  )}
                </div>
              )}
            </div>
          ))}
          <div ref={endRef} />
        </div>

        {(files.length > 0 || up) && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-stone-200 px-4 pt-2 text-xs">
            {files.map((f, i) => <span key={i} className="rounded-full bg-stone-100 px-2 py-0.5">📎 {f.name} <button type="button" onClick={() => setFiles(files.filter((_, j) => j !== i))} className="ml-1 text-stone-500 hover:text-red-600">×</button></span>)}
            {up && <span className="text-stone-400">Adding…</span>}
          </div>
        )}
        <form onSubmit={(e) => { e.preventDefault(); void send(input); }} className="border-t border-stone-200 p-3">
          <div className="mb-2 flex items-center gap-2 text-[12px]">
            <div className="inline-flex overflow-hidden rounded-lg border border-stone-300">
              <button type="button" onClick={() => setMode("chat")} className={`px-3 py-1 font-semibold ${mode === "chat" ? "bg-stone-900 text-white" : "bg-white text-stone-700 hover:bg-stone-50"}`}>Chat</button>
              <button type="button" onClick={() => setMode("research")} className={`px-3 py-1 font-semibold ${mode === "research" ? "bg-sky-700 text-white" : "bg-white text-stone-700 hover:bg-stone-50"}`}>Research</button>
            </div>
            <span className="text-stone-500">{mode === "research" ? "Many web searches, cross-checked, a structured report with sources. Takes a few minutes." : "Quick answers. Searches the web and your data when it needs to."}</span>
          </div>
          <div className="flex items-end gap-2">
            <input ref={pick} type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp,.gif" className="hidden" onChange={(e) => void upload(e.target.files)} />
            <button type="button" onClick={() => pick.current?.click()} title="Attach a drawing, PDF or picture" className="rounded-lg border border-stone-300 px-3 py-2 text-base hover:bg-stone-50">📎</button>
            <textarea value={input} onChange={(e) => setInput(e.target.value)} rows={2} placeholder="Ask anything… (Enter sends, Shift+Enter for a new line)"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(input); } }}
              className="min-w-0 flex-1 resize-none rounded-lg border border-stone-300 px-3 py-2 text-[14px] focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500" />
            {busy
              ? <button type="button" onClick={() => abort.current?.abort()} className="rounded-lg border border-stone-400 bg-white px-4 py-2 text-sm font-semibold text-stone-800 hover:bg-stone-50">Stop</button>
              : <button disabled={!input.trim()} className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-40">Send</button>}
          </div>
        </form>
      </div>
    </div>
  );
}
