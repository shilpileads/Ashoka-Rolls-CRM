"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";

type Row = Record<string, string | number | null>;
const LABEL: Record<string, string> = {
  rateCard: "Re-coating rate card", pipeThickness: "Pipe thickness (by pipe OD, next size up)", hubWeight: "Hub/Gudgeons weight (Steel pipe)", flangeWeight: "Flange weight (Cast iron pipe)",
  machining: "Machining cost (by finished dia)", metalRates: "Metal rates", grindingRates: "Grinding rates (Job Work)", repairRates: "Repair rates (Job Work)",
};
const FIXED = new Set(["key", "metal"]);       // identity fields: edited rates, not the names the logic looks up

function One({ name, version, initial, canEdit }: { name: string; version: number; initial: Row[]; canEdit: boolean }) {
  const router = useRouter();
  const [rows, setRows] = useState<Row[]>(initial);
  const [note, setNote] = useState("");
  const [msg, setMsg] = useState("");
  const cols = Object.keys(initial[0] ?? {});
  const dirty = JSON.stringify(rows) !== JSON.stringify(initial);
  const set = (i: number, k: string, v: string) => setRows((p) => p.map((r, j) => (j !== i ? r : { ...r, [k]: v === "" ? null : typeof initial[0][k] === "number" ? (Number.isFinite(+v) ? +v : r[k]) : v })));
  const save = async () => {
    setMsg("Saving…");
    const r = await fetch("/api/costing/tables", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, data: rows, note }) });
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; version?: number };
    if (r.ok && j.ok) { setMsg(`Saved as version ${j.version}`); router.refresh(); } else setMsg(j.error ?? "Could not save");
  };
  return (
    <details className="mb-2 rounded-lg border border-stone-300 bg-white">
      <summary className="cursor-pointer px-3 py-2 text-[13px] font-semibold">{LABEL[name] ?? name} <span className="font-normal text-stone-600">· version {version} · {rows.length} rows</span></summary>
      <div className="overflow-x-auto px-3 pb-3">
        <table className="w-full text-[12px]"><thead><tr>{cols.map((c) => <th key={c} className="px-1 py-1 text-left text-[10.5px] uppercase text-stone-600">{c}</th>)}</tr></thead><tbody>
          {rows.map((r, i) => (
            <tr key={i}>{cols.map((c) => (
              <td key={c} className="px-0.5 py-0.5">
                {FIXED.has(c) || !canEdit ? <span className="px-1">{String(r[c] ?? "NA")}</span>
                  : <input value={r[c] == null ? "" : String(r[c])} placeholder="NA" onChange={(e) => set(i, c, e.target.value)} className="w-full min-w-[70px] rounded border border-stone-300 px-1 py-0.5" />}
              </td>
            ))}</tr>
          ))}
        </tbody></table>
        {canEdit ? (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="What changed and why (optional)" className="min-w-[260px] flex-1 rounded border border-stone-300 px-2 py-1 text-[12px]" />
            <button disabled={!dirty} onClick={save} className="rounded-md border border-black bg-black px-3 py-1 text-[12px] font-semibold text-white disabled:opacity-40">Save as new version</button>
            {dirty ? <button onClick={() => setRows(initial)} className="rounded-md border border-stone-300 px-3 py-1 text-[12px]">Undo changes</button> : null}
            <span className="text-[12px] text-stone-700">{msg}</span>
          </div>
        ) : <div className="mt-2 text-[12px] text-stone-600">Only an admin can change these tables.</div>}
      </div>
    </details>
  );
}

export default function TablesEditor({ tables, versions, canEdit }: { tables: Record<string, Row[]>; versions: Record<string, number>; canEdit: boolean }) {
  return <>{Object.keys(LABEL).map((n) => <One key={`${n}-${versions[n]}`} name={n} version={versions[n]} initial={tables[n]} canEdit={canEdit} />)}</>;
}
