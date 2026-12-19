import { PageHead } from "@/components/ui";
import { HUB_TABLE, MACHINING_TABLE, RULES, RULE_POINTS } from "@/lib/costRules";

export default function CostingRules() {
  return (
    <>
      <PageHead title="Costing rules" sub="" />
      <div className="grid gap-4 lg:grid-cols-2">
        {RULE_POINTS.map((g) => (
          <div key={g.title} className="rounded-xl border border-stone-300 bg-white p-4">
            <div className="mb-1.5 text-[14px] font-bold text-stone-950">{g.title}</div>
            <ul className="ml-4 list-disc space-y-1 text-[13px] leading-relaxed text-stone-950">{g.points.map((p, i) => <li key={i}>{p}</li>)}</ul>
          </div>
        ))}
        <div className="rounded-xl border border-stone-300 bg-white p-4">
          <div className="mb-1.5 text-[14px] font-bold text-stone-950">Hub weight by pipe diameter</div>
          <table className="text-[13px] tabular-nums text-stone-950">
            <thead><tr><th className="pr-8 text-left">Pipe dia (mm)</th><th className="text-right">Hub (kg)</th></tr></thead>
            <tbody>{HUB_TABLE.map(([d, w]) => <tr key={d} className="border-t border-stone-100"><td className="pr-8 py-0.5">{d}</td><td className="text-right">{w}</td></tr>)}</tbody>
          </table>
          <div className="mt-2 text-[12px] text-stone-900">Steel ₹{RULES.steelRate} per kg · cast iron ₹{RULES.castIronRate} per kg · margin {RULES.margin}%</div>
        </div>
        <div className="rounded-xl border border-stone-300 bg-white p-4">
          <div className="mb-1.5 text-[14px] font-bold text-stone-950">Machining by roller diameter</div>
          <table className="text-[13px] tabular-nums text-stone-950">
            <thead><tr><th className="pr-8 text-left">Roller dia (mm)</th><th className="text-right">Rs</th></tr></thead>
            <tbody>{MACHINING_TABLE.map(([d, w]) => <tr key={d} className="border-t border-stone-100"><td className="pr-8 py-0.5">{d}</td><td className="text-right">{w.toLocaleString("en-IN")}</td></tr>)}</tbody>
          </table>
        </div>
      </div>
    </>
  );
}
