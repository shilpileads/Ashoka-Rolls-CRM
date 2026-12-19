"use client";
import { useEffect, useState } from "react";

interface Cfg { url: string; company: string }
type Res = { error?: string; companies?: string[]; counts?: Record<string, number>; from?: string; to?: string };

/** The "Tally" button on the dashboard: address of each Tally PC, a connection test and a read-only look at what is there. */
export default function TallySync() {
  const [open, setOpen] = useState(false);
  const [units, setUnits] = useState<{ key: string; label: string }[]>([]);
  const [cfg, setCfg] = useState<Record<string, Cfg>>({});
  const [res, setRes] = useState<Record<string, Res>>({});
  const [busy, setBusy] = useState("");
  useEffect(() => { if (open && !units.length) fetch("/api/tally").then((r) => r.json()).then((j) => { setUnits(j.units); setCfg(j.cfg); }); }, [open, units.length]);
  const go = async (unit: string, action: "save" | "test" | "preview") => {
    setBusy(unit + action);
    try {
      const r = await fetch("/api/tally", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ unit, action, ...cfg[unit] }) });
      const body: Res = action === "save" ? {} : ((await r.json()) as Res);
      setRes((p) => ({ ...p, [unit]: body }));
    } catch { setRes((p) => ({ ...p, [unit]: { error: "Could not reach the app." } })); }
    finally { setBusy(""); }
  };
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen(!open)} className="rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-sm font-semibold text-stone-800 shadow-sm hover:border-stone-500">⟳ Tally</button>
      {open && (
        <div className="absolute right-0 z-40 mt-2 w-[26rem] max-w-[92vw] rounded-xl border border-stone-300 bg-white p-3 text-[13px] shadow-xl">
          <div className="mb-2 font-semibold">Tally connection</div>
          <p className="mb-2 text-[12px] text-stone-600">On each Tally PC: Tally &rarr; F1 Help &rarr; Settings &rarr; Connectivity &rarr; turn on the XML / ODBC server (port 9000). Then type that PC&apos;s address here. The app only reads from Tally and never writes to it.</p>
          {units.map((u) => {
            const r = res[u.key];
            return (
              <div key={u.key} className="mb-3 rounded-lg border border-stone-200 p-2">
                <div className="mb-1 font-semibold">{u.label}</div>
                <input value={cfg[u.key]?.url ?? ""} onChange={(e) => setCfg({ ...cfg, [u.key]: { ...cfg[u.key], url: e.target.value } })} placeholder="PC address, e.g. 192.168.1.25:9000" className="mb-1 w-full rounded border border-stone-300 px-2 py-1" />
                <input value={cfg[u.key]?.company ?? ""} onChange={(e) => setCfg({ ...cfg, [u.key]: { ...cfg[u.key], company: e.target.value } })} placeholder="Company name in Tally (fill after the test shows it)" className="w-full rounded border border-stone-300 px-2 py-1" />
                <div className="mt-1.5 flex gap-2">
                  <button type="button" disabled={!!busy} onClick={() => go(u.key, "test")} className="rounded border border-stone-300 px-2 py-1 hover:bg-stone-50 disabled:opacity-50">{busy === u.key + "test" ? "Testing…" : "Test connection"}</button>
                  <button type="button" disabled={!!busy} onClick={() => go(u.key, "preview")} className="rounded border border-stone-300 px-2 py-1 hover:bg-stone-50 disabled:opacity-50">{busy === u.key + "preview" ? "Reading…" : "See last 30 days"}</button>
                  <button type="button" disabled={!!busy} onClick={() => go(u.key, "save")} className="ml-auto rounded bg-stone-900 px-2 py-1 text-white disabled:opacity-50">Save</button>
                </div>
                {r?.error && <div className="mt-1.5 rounded bg-red-50 p-1.5 text-[12px] text-red-800">{r.error}</div>}
                {r?.companies && <div className="mt-1.5 rounded bg-emerald-50 p-1.5 text-[12px] text-emerald-900">Connected. Companies open in Tally: {r.companies.length ? r.companies.join(" · ") : "(none listed)"}</div>}
                {r?.counts && <div className="mt-1.5 rounded bg-stone-50 p-1.5 text-[12px]">Vouchers {r.from} to {r.to}: {Object.keys(r.counts).length ? Object.entries(r.counts).map(([k, v]) => `${k} ${v}`).join(" · ") : "none found"}</div>}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
