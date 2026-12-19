"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/** The sales manager(s) of a company: a main manager and, if two people share it, a second one. Changing either asks first and says how many enquiries will change. */
export default function CompanyManagerSelect({ clientId, company, current, second, managers, counts, total }: {
  clientId: number; company: string; current: number | null; second: number | null; managers: { id: number; name: string }[];
  counts: Record<string, number>; total: number;
}) {
  const router = useRouter();
  const [main, setMain] = useState(current ? String(current) : "");
  const [sec, setSec] = useState(second ? String(second) : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  useEffect(() => { if (!ok) return; const t = setTimeout(() => setOk(""), 4000); return () => clearTimeout(t); }, [ok]);
  const nm = (v: string) => managers.find((m) => String(m.id) === v)?.name ?? "?";
  const has = (v: string) => counts[v] ?? 0;
  async function save(m: string, s: string) {
    const changed = m ? (s ? total - has(m) - has(s) : total - has(m)) : total - has("none");
    const msg = !m
      ? `Remove the sales manager from ${company}? ${changed} enquir${changed === 1 ? "y" : "ies"} will become Unassigned.`
      : s
        ? `${nm(m)} + ${nm(s)} will be the sales managers of ${company}.\nEnquiries already with either of them stay as they are. ${changed} other${changed === 1 ? "" : "s"} (nobody, or someone else) will go to ${nm(m)}.`
        : `${nm(m)} will be the sales manager of ${company} and of ALL its ${total} enquiries.\n${changed} will change.`;
    if (!window.confirm(msg)) return;
    setBusy(true); setErr("");
    try {
      const r = await fetch("/api/company-manager", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ client_id: clientId, manager_id: m ? parseInt(m, 10) : null, second_id: s ? parseInt(s, 10) : null }) });
      if (!r.ok) throw new Error("save failed");
      setMain(m); setSec(m ? s : ""); setOk(m ? (s ? `✓ Saved: ${nm(m)} + ${nm(s)}` : `✓ Saved: ${nm(m)}`) : "✓ Saved: unassigned"); router.refresh();
    } catch { setErr("Not saved - reload the page"); }
    setBusy(false);
  }
  const cls = (on: boolean) => `w-56 rounded-md border px-2 py-1 text-[13px] font-semibold text-black focus:outline-none ${on ? "border-stone-300 bg-white" : "border-red-200 bg-red-50"}`;
  return (
    <div className="flex flex-col gap-1">
      <select value={main} disabled={busy} onChange={(e) => save(e.target.value, e.target.value === sec ? "" : sec)} className={cls(!!main)} title="Main sales manager">
        <option value="">Unassigned</option>
        {managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      <select value={sec} disabled={busy || !main} onChange={(e) => save(main, e.target.value)} className={`${cls(true)} ${!main ? "opacity-40" : ""} font-normal`} title="Second sales manager (optional)">
        <option value="">+ Second manager (optional)</option>
        {managers.filter((m) => String(m.id) !== main).map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
      </select>
      {!main ? <div className="text-[11.5px] text-stone-500">Pick the main manager first, then a second one can be added.</div> : null}
      {ok ? <div className="rounded-md bg-emerald-100 px-2 py-1 text-[12.5px] font-bold text-emerald-900">{ok}</div> : null}
      {ok ? <div role="status" className="fixed right-5 top-5 z-[100] flex items-center gap-2 rounded-xl border border-emerald-400 bg-emerald-600 px-4 py-3 text-[15px] font-bold text-white shadow-lg"><span className="text-[18px] leading-none">✓</span> {ok.replace("✓ ", "")}</div> : null}
      {err ? <div className="text-[11px] text-red-700">{err}</div> : null}
    </div>
  );
}
