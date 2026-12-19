import { query } from "@/lib/db";
import { updateRate } from "@/lib/actions";
import { PageHead, inputCls, btnGhost } from "@/components/ui";

export default async function Rates() {
  const rows = await query<{ id: number; work_type: string; section: string; roll_type: string; coating: string; thickness: string; hardness: string; min_rate: string; std_rate: string; rate_unit: string; dia_from: number | null; dia_to: number | null; notes: string }>(
    "SELECT * FROM rate_card r ORDER BY (SELECT min(b.id) FROM rate_card b WHERE b.section=r.section), (SELECT min(b.id) FROM rate_card b WHERE b.section=r.section AND b.roll_type=r.roll_type), r.id");
  const steel = await query<{ kind: string; label: string; rs_per_kg: number }>("SELECT kind,label,rs_per_kg FROM steel_rates ORDER BY kind, rs_per_kg");
  return (
    <>
      <PageHead title="Rate card" sub="Mohit's min / std rates. Edit a row and save — new quotations use the updated values." />
      <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white shadow-sm">
        <table className="w-full min-w-[1000px] text-sm">
          <thead className="bg-stone-50 text-left text-xs uppercase tracking-wide text-stone-500">
            <tr><th className="p-2">Work</th><th className="p-2">Section</th><th className="p-2">Roll</th><th className="p-2">Coating</th><th className="p-2">Thick (mm)</th><th className="p-2">Hardness</th><th className="p-2">Min</th><th className="p-2">Std</th><th className="p-2">Unit</th><th></th></tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-stone-100">
                <td className="p-2">{r.work_type}</td><td className="p-2">{r.section}</td>
                <td className="p-2">{r.roll_type}{r.dia_from ? ` (${r.dia_from}-${r.dia_to} mm)` : ""}</td>
                <td className="p-1"><input form={`r${r.id}`} name="coating" defaultValue={r.coating} className={inputCls} /></td>
                <td className="p-1"><input form={`r${r.id}`} name="thickness" defaultValue={r.thickness} className={inputCls + " !w-20"} /></td>
                <td className="p-1"><input form={`r${r.id}`} name="hardness" defaultValue={r.hardness} className={inputCls + " !w-28"} /></td>
                <td className="p-1"><input form={`r${r.id}`} name="min_rate" defaultValue={r.min_rate} className={inputCls + " !w-20"} /></td>
                <td className="p-1"><input form={`r${r.id}`} name="std_rate" defaultValue={r.std_rate} className={inputCls + " !w-20"} /></td>
                <td className="p-2 text-xs text-stone-500">{r.rate_unit}</td>
                <td className="p-1">
                  <form id={`r${r.id}`} action={updateRate}><input type="hidden" name="id" value={r.id} /><button className={btnGhost}>Save</button></form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2 className="mb-2 mt-6 text-sm font-semibold text-stone-700">Steel / casting Rs per kg options (dropdowns in the new-roll costing)</h2>
      <p className="mb-2 text-xs text-stone-500">Values seen in Mohit's costing sheet. A rule to pick the rate automatically can be added later.</p>
      <div className="flex flex-wrap gap-2 text-xs">
        {["pipe", "shaft", "casting"].map((k) => (
          <div key={k} className="rounded-lg border border-stone-200 bg-white p-2"><b className="capitalize">{k}:</b> {steel.filter((s) => s.kind === k).map((s) => s.rs_per_kg).join(", ")}</div>
        ))}
      </div>
    </>
  );
}
