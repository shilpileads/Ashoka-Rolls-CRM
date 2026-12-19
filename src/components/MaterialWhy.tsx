import type { Criterion, Material } from "@/lib/costRules";
import { RULES } from "@/lib/costRules";

/**
 * Steel or cast iron in three short lines: the two choices (the one that fits is selected), the reason, and the checks as small yes / no tags.
 * Under them, a folded reminder of the theory. `chosen` is what a person picked ("" = the app's own pick).
 */
export default function MaterialWhy({ list, suggest, why, decided = true, chosen = "", onPick, noRates = false }: { noRates?: boolean; list: Criterion[]; suggest: Material; why: string; decided?: boolean; chosen?: Material | ""; onPick?: (m: Material) => void }) {
  // blank until there is something to decide from, or until a person picks
  const on: Material | "" = chosen || (decided ? suggest : "");
  const opt = (m: Material, label: string) => (
    <button type="button" disabled={!onPick} onClick={() => onPick?.(m)}
      className={`rounded-lg border-2 px-3 py-1.5 text-left text-[13px] font-semibold ${on === m ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300 bg-white text-stone-950 hover:border-stone-600"}`}>
      {on === m ? "● " : "○ "}{label}
    </button>
  );
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        {opt("steel", `Steel · hub, shrink-fitted${noRates ? "" : ` · ₹${RULES.steelRate}/kg`}`)}
        {opt("ci", `Cast iron · flange, bolted${noRates ? "" : ` · ₹${RULES.castIronRate}/kg`}`)}
        <span className="text-[11.5px] text-stone-800">{chosen ? "your choice" : decided ? "picked by the app" : "not picked yet"}</span>
      </div>
      <div className="text-[12.5px] text-stone-950"><b>Why:</b> {chosen ? "chosen by hand" : decided ? why.replace(/^[^:]*:\s*/, "") : "nothing to go on yet. It picks itself once the roller, the pipe material or the drawing is filled in, or press one above."}</div>
      <div className="flex flex-wrap gap-1.5">
        {list.map((c, i) => (
          <span key={i} title={`${c.text}${c.note ? ` (${c.note})` : ""}`}
            className={`rounded px-2 py-0.5 text-[11.5px] ${c.state === "yes" ? "bg-emerald-100 text-emerald-950" : c.state === "no" ? "bg-red-100 text-red-950" : "bg-stone-100 text-stone-800"}`}>
            {c.short ?? c.text}: <b>{c.state === "yes" ? "yes" : c.state === "no" ? "no" : "?"}</b>
          </span>
        ))}
      </div>
      <details className="rounded-md border border-stone-200 bg-stone-50 px-3 py-1.5 text-[12.5px] leading-relaxed text-stone-950">
        <summary className="cursor-pointer font-semibold">Reminder: how a steel roll and a cast iron roll differ</summary>
        <div className="mt-1.5 grid gap-3 md:grid-cols-2">
          <div>
            <div className="font-bold">Steel roll</div>
            <ul className="ml-4 list-disc">
              <li>The pipe (shell) is steel: M.S. seamless pipe.</li>
              <li>The ends are <b>hubs</b>, also called <b>gudgeons</b> or <b>plates</b>.</li>
              <li>The hubs are <b>shrink-fitted</b> onto the pipe. They are <b>not bolted</b>.</li>
              <li>Any kind of roll can be steel.</li>
              {!noRates && <li>Rate ₹{RULES.steelRate} per kg; hub weight from the hub sheet, by pipe dia.</li>}
            </ul>
          </div>
          <div>
            <div className="font-bold">Cast iron roll</div>
            <ul className="ml-4 list-disc">
              <li>The shell is cast iron, usually with a wall above {RULES.castIronAboveThk} mm.</li>
              <li>The ends are <b>flanges</b>, and they are <b>bolted</b> on.</li>
              <li>Only <b>press, size press and touch rolls</b> are cast iron, no other roll.</li>
              <li>The drawing may not show the bolts, so a missing bolt does not prove steel.</li>
              {!noRates && <li>Rate ₹{RULES.castIronRate} per kg; flange weight from the flange sheet, by roller dia and bearing.</li>}
            </ul>
          </div>
        </div>
        <div className="mt-1.5"><b>How the app decides:</b> flanges and bolts on the drawing, then a hub or gudgeon on the drawing, then the pipe material on the drawing, then the type of roll, then the wall thickness. Press a button above to overrule it.</div>
      </details>
    </div>
  );
}
