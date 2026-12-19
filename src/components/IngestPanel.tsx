"use client";
import { useEffect, useState } from "react";
import { btnCls, btnGhost, inputCls } from "@/components/ui";

interface Status {
  running: boolean; file: string | null; mailbox: string | null; bytesDone: number; bytesTotal: number;
  processed: number; skipped: number; errors: number; newEnquiries: number; newClients: number; newQuotes: number;
  matched: number; review: number; byKind: Record<string, number>; lastError: string | null; current: string | null;
}
interface Resp { status: Status; files: { name: string; mb: number }[]; dir: string }

export default function IngestPanel() {
  const [d, setD] = useState<Resp | null>(null);
  const [file, setFile] = useState("");
  const [mailbox, setMailbox] = useState("marketing");
  const [msg, setMsg] = useState("");

  const load = async () => {
    try { const r = await fetch("/api/ingest", { cache: "no-store" }); setD(await r.json()); } catch { /* server restarting */ }
  };
  useEffect(() => {
    load();
    const t = setInterval(load, 2000);
    return () => clearInterval(t);
  }, []);

  const start = async () => {
    setMsg("");
    const r = await fetch("/api/ingest", { method: "POST", body: JSON.stringify({ file, mailbox }) });
    const j = await r.json();
    if (!r.ok) setMsg(j.error);
    load();
  };
  const forget = async () => {
    if (!file || !confirm("Remove everything read from this file so it can be read again?")) return;
    const r = await fetch("/api/ingest", { method: "POST", body: JSON.stringify({ forget: true, file }) });
    setMsg(r.ok ? "Cleared. You can read it again." : (await r.json()).error);
    load();
  };
  const stop = async () => { await fetch("/api/ingest", { method: "POST", body: JSON.stringify({ stop: true }) }); load(); };

  const s = d?.status;
  const pct = s && s.bytesTotal > 0 ? Math.min(100, Math.round((s.bytesDone / s.bytesTotal) * 100)) : 0;

  return (
    <div className="space-y-3 rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
      <h2 className="text-sm font-semibold text-stone-700">Read a mailbox export (.mbox)</h2>
      {d && d.files.length === 0 && (
        <p className="text-sm text-stone-600">No .mbox files yet. Put the Google Takeout export(s) in <code>{d.dir}</code> — one file per mailbox (or per label).</p>
      )}
      {d && d.files.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-xs font-medium text-stone-600">File
            <select value={file} onChange={(e) => setFile(e.target.value)} className={inputCls + " mt-1 !w-72"}>
              <option value="">Choose…</option>
              {d.files.map((f) => <option key={f.name} value={f.name}>{f.name} ({f.mb} MB)</option>)}
            </select>
          </label>
          <label className="text-xs font-medium text-stone-600">Mailbox
            <select value={mailbox} onChange={(e) => setMailbox(e.target.value)} className={inputCls + " mt-1 !w-40"}>
              <option>marketing</option><option>info</option><option>sales</option><option>mohit</option>
            </select>
          </label>
          <button className={btnCls} disabled={!file || s?.running} onClick={start}>Start reading</button>
          {s?.running && <button className={btnGhost} onClick={stop}>Stop</button>}
          {!s?.running && file && <button className={btnGhost} onClick={forget}>Forget &amp; re-read</button>}
        </div>
      )}
      {msg && <p className="text-sm text-red-600">{msg}</p>}
      {s && (s.running || s.processed > 0 || s.skipped > 0) && (
        <div>
          <div className="mb-1 flex justify-between text-xs text-stone-600">
            <span>{s.running ? "Reading" : "Finished"} {s.file} · {s.mailbox}@ · {pct}%</span>
            <span>{s.processed.toLocaleString("en-IN")} emails read{s.skipped ? ` · ${s.skipped} already stored` : ""}{s.errors ? ` · ${s.errors} errors` : ""}</span>
          </div>
          <div className="h-2 w-full rounded-full bg-stone-100"><div className="h-2 rounded-full bg-red-600" style={{ width: `${pct}%` }} /></div>
          {s.current && <div className="mt-1 truncate text-xs text-stone-400">{s.current}</div>}
          <div className="mt-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-5">
            <div><div className="text-xs text-stone-500">Matched to client/enquiry</div><b>{s.matched}</b></div>
            <div><div className="text-xs text-stone-500">New enquiries</div><b>{s.newEnquiries}</b></div>
            <div><div className="text-xs text-stone-500">New quotations parsed</div><b>{s.newQuotes}</b></div>
            <div><div className="text-xs text-stone-500">New prospects</div><b>{s.newClients}</b></div>
            <div><div className="text-xs text-stone-500">Needs review</div><b>{s.review}</b></div>
          </div>
          <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
            {Object.entries(s.byKind).sort((a, b) => b[1] - a[1]).map(([k, v]) => <span key={k} className="rounded-full bg-stone-100 px-2 py-0.5">{k.replace("_", " ")}: <b>{v}</b></span>)}
          </div>
          {s.lastError && <p className="mt-2 text-xs text-amber-700">Last note: {s.lastError}</p>}
        </div>
      )}
    </div>
  );
}
