import Link from "next/link";
import { PageHead } from "@/components/ui";
import { loadTables } from "@/lib/costDash/store";
import { HUB_CI_RATE, MACHINING_ALLOWANCE, NEW_ROLL_MARGIN, STD_BEARING } from "@/lib/costDash/newRoll";

export const dynamic = "force-dynamic";

type Rule = { t: string; d: string; tag?: "auto" | "typed" | "ask" };
const TAG: Record<string, string> = {
  auto: "border-emerald-300 bg-emerald-50 text-emerald-800",
  typed: "border-sky-300 bg-sky-50 text-sky-900",
  ask: "border-amber-300 bg-amber-50 text-amber-900",
};
const TAGTXT: Record<string, string> = { auto: "automatic", typed: "you can type over it", ask: "flagged to ask" };

function Section({ n, title, sub, rules }: { n: string; title: string; sub?: string; rules: Rule[] }) {
  return (
    <section className="overflow-hidden rounded-lg border border-stone-300 bg-white">
      <div className="flex items-baseline gap-2 bg-[#1f2a44] px-3 py-1.5 text-white">
        <span className="text-[12px] font-bold opacity-70">{n}</span>
        <h2 className="text-[13px] font-extrabold uppercase tracking-wider">{title}</h2>
        {sub ? <span className="ml-auto text-[11.5px] opacity-80">{sub}</span> : null}
      </div>
      <ul className="divide-y divide-stone-100">
        {rules.map((r, k) => (
          <li key={k} className="grid grid-cols-[170px_1fr_auto] items-start gap-3 px-3 py-1.5 text-[13px]">
            <span className="font-semibold text-stone-900">{r.t}</span>
            <span className="text-stone-800">{r.d}</span>
            {r.tag ? <span className={`whitespace-nowrap rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${TAG[r.tag]}`}>{TAGTXT[r.tag]}</span> : <span />}
          </li>
        ))}
      </ul>
    </section>
  );
}


type Step = { n: string; title: string; points: string[]; opens?: string };
/** The whole way a costing is decided, in the order the sheet works, with what opens up or fades at each choice. */
const STEPS: Step[] = [
  { n: "1", title: "The enquiry is read", points: [
    "Client, roller lines, dia, face length, quantity, bearing, shell thickness and the drawing come from the saved enquiry. Nothing is typed again.",
    "Each roller line is costed on its own sheet, with its own type of work (new roller, or job work). The summary page adds the lines.",
  ] },
  { n: "2", title: "The roller and coating are picked from the rate card", points: [
    "The costing and the quotation use the same rate card, the same dropdown and the same picking rule.",
    "The roll's own words are matched first; if the enquiry names no roller, the roller of the quotation already saved for the same enquiry is used. Another company's enquiries are never used by the costing.",
    "Picking a line fills the coating name, the coating thickness (the higher end of the range), the hardness and the Std / Min rate.",
  ], opens: "A roller that is not on the rate card is added with “+ Roller not in the rate card? Add it”." },
  { n: "3", title: "The metal of the pipe is decided (the first rule that applies)", points: [
    "1. Material written on the drawing.   2. Shrink-fitted hub/gudgeons on the drawing → Steel.   3. Flanges and bolts on the drawing → Cast iron.",
    "4. Dia 800 and above → Cast iron (about 90% of cases); dia 1200 to 1500 is always Cast iron.   5. Shell thickness above 60 mm is usually Cast iron.   6. Below dia 800, Cast iron only in press-type rollers.",
    "Clicking Steel or Cast iron on the sheet always overrides.",
  ], opens: "Steel → the Hub/Gudgeons and the Shaft open, the Flange fades.   Cast iron → the Flange opens, the Hub/Gudgeons and the Shaft fade." },
  { n: "4", title: "Pipe", points: [
    "Pipe OD: finished dia − 2 × coating thickness (Cast iron: + 30 mm machining).",
    "Pipe thickness: from the enquiry, else the table. Cast iron: the table value, not below the usual minimum for the dia (dia 1000 → 80 mm, 1200 → 90 mm, 1500 → 120 mm), then + 5 mm. This is the default; a typed or picked thickness is used as given.",
    "Pipe length (every roller): face length + 70 mm. Weight: (OD − thickness) × thickness × 3.14 × 7.8 × length / 1,000,000. Rate: Steel 95 (or 80), Cast iron 115 per kg.",
    "Pipe OD for the quotation: the pipe OD used in the costing + 15 mm (for every pipe). The quotation never says it was added.",
  ] },
  { n: "5", title: "Hub/Gudgeons (Steel pipe) or Flange (Cast iron pipe)", points: [
    "Hub/Gudgeons: weight from the hub/gudgeons table (next size up of pipe OD) × rate (Cast iron hub/gudgeons 90, Steel = the Steel rate).",
    "Flange: the flange is C.S (cast steel), always Rs 100 per kg. Raw weight from the flange table by flange size and bearing size (last 2 digits of the bearing number; 1200 uses the standard 68 when the number does not fit).",
  ] },
  { n: "6", title: "Shaft (only when there are hub/gudgeons)", points: [
    "Shaft OD: from the enquiry or drawing, else the last 2 digits of the bearing number × 6.5. Weight: OD × OD × 3.14 × 7.8 × length / 4,000,000. Rate by the shaft metal.",
    "A Cast iron pipe takes flanges, so no shaft is costed.",
  ] },
  { n: "7", title: "Value addition", points: ["40% of (pipe + hub/gudgeons or flange + shaft), unless changed."] },
  { n: "8", title: "Coating", points: ["Finished dia × face length × coating rate / 100. The rate is the rate card's Std (or Min), or typed."] },
  { n: "9", title: "Machining", points: ["The machining table, next size up of finished dia. Above the largest size in the table (1200), the largest size's cost is used."] },
  { n: "10", title: "Sleeve and other charges", points: ["Typed. If “other” is described but has no price, the total stays NA."] },
  { n: "11", title: "Total, final price and approval", points: [
    "Total = every part added up; NA if any part is NA (the red boxes say which). Every number can be typed over.",
    "Final price (optional): type a price, or reduce / add an amount or a percentage. This is the price that goes on the quotation.",
    "Only the MD or an admin approves. Any later edit puts the costing back to draft.",
  ] },
  { n: "12", title: "The quotation", points: [
    "A quotation made directly never calculates a price: the price each is what is typed, or what is read from the enquiry, or the costing's final price or total.",
    "Roller and coating: the same dropdown and rule as the costing. “BDR” is taken out of the roller name when printed (“Press Top Roll - BDR” prints as “Press Top Roll”); coating types and any other text keep it.",
    "Shell OD and thickness printed come from the costing. “Manufactured with C.I. Pipe” and “Fitted with C.S Bolted Flange” are suggested for a Cast iron costing.",
    "Free to write anywhere: the opening and closing sentences, text blocks in four places, text rows between rollers (for example OPTION A), and the “Edit this quotation with AI” chat.",
  ] },
];

function Flow() {
  return (
    <div className="mb-6">
      <h3 className="mb-1.5 text-[15px] font-bold">How a costing is decided, step by step</h3>
      <ol className="space-y-2">
        {STEPS.map((st) => (
          <li key={st.n} className="overflow-hidden rounded-lg border border-stone-300 bg-white">
            <div className="flex items-center gap-2 bg-[#1f2a44] px-3 py-1.5 text-white">
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-white px-1 text-[11px] font-extrabold text-[#1f2a44]">{st.n}</span>
              <span className="text-[13px] font-extrabold uppercase tracking-wide">{st.title}</span>
            </div>
            <ul className="space-y-1 px-4 py-2 text-[13px] text-black">
              {st.points.map((x, k) => <li key={k} className="list-disc">{x}</li>)}
            </ul>
            {st.opens ? <div className="border-t border-emerald-200 bg-emerald-50 px-4 py-1.5 text-[12.5px] font-semibold text-emerald-900">{st.opens}</div> : null}
          </li>
        ))}
      </ol>
      <p className="mt-2 text-[12px] text-stone-700">A costing approved before the pipe rules, the C.S flange rate and the machining rule keeps the way it was worked out. The sections below list every rule and rate in detail.</p>
    </div>
  );
}

/** Every rule the costing dashboards follow, in one place. The numbers are read from the live tables, so this page never goes out of date. */
export default async function DashboardRules() {
  const { tables: T } = await loadTables();
  const rate = (m: string) => T.metalRates.find((r) => r.metal === m)?.rate;
  const ci = rate("Cast iron") ?? 115, steel = rate("Steel") ?? 95, hub = rate("Cast iron hub") ?? HUB_CI_RATE;
  const std = Object.entries(STD_BEARING).map(([s, b]) => `flange size ${s}: ${b}`).join(", ");
  const sizes = [...new Set(T.flangeWeight.map((r) => r.size))].sort((a, b) => a - b).join(", ");
  const mach = T.machining;
  return (
    <>
      <PageHead title="Costing dashboard rules" sub="Every rule the New Roller and Job Work dashboards follow. A value worked out by a rule can be typed over on the sheet; a typed value always wins." />
      <div className="mb-3 flex flex-wrap gap-2 text-[12px]">
        {(["auto", "typed", "ask"] as const).map((k) => <span key={k} className={`rounded-full border px-2 py-0.5 font-semibold ${TAG[k]}`}>{TAGTXT[k]}</span>)}
        <span className="flex-1" />
        <Link href="/costing/tables" className="rounded-md border border-stone-300 bg-white px-2.5 py-1 font-semibold hover:bg-stone-50">Rates and tables</Link>
      </div>

      <Flow />
      <h3 className="mb-1.5 text-[15px] font-bold">Details by section: New roller</h3>
      <div className="space-y-3">
        <Section n="1" title="Pipe" rules={[
          { t: "Pipe OD, Steel", d: "Finished dia − 2 × coating thickness. (Dia 1200, coating 25 → 1150.)", tag: "typed" },
          { t: "Pipe OD, Cast iron", d: `Finished dia − 2 × coating thickness + ${MACHINING_ALLOWANCE} mm machining allowance, built into the rule. (Dia 1200, coating 25 → 1150 + ${MACHINING_ALLOWANCE} = 1180.)`, tag: "typed" },
          { t: "Coating thickness", d: "From the enquiry or drawing, else the higher end of the rate card range.", tag: "typed" },
          { t: "Pipe thickness", d: "From the enquiry, else the average of the table range for the next size up of pipe OD (pipe OD 910–1200: 60 mm).", tag: "typed" },
          { t: "Pipe thickness, Cast iron pipe", d: "Taken by default (about 90% of cases), and can be changed any time: the table's thickness, but not below the usual minimum for the roller's finished dia: dia 1000 → 80 mm, dia 1200 → 90 mm, dia 1500 → 120 mm (a dia in between uses the one below). Then 5 mm is added, for a Cast iron pipe only. (Dia 1200: table 60, minimum 90, so 90 + 5 = 95 mm.) A thickness from the enquiry, or typed or picked from the table by hand, is used as given.", tag: "auto" },
          { t: "Pipe length", d: "Face length + 70 mm, for every pipe of every roller. The costing weighs this longer pipe. The face length itself stays as enquired.", tag: "auto" },
          { t: "Pipe OD for the quotation", d: "The pipe OD on the costing sheet + 15 mm, for every pipe. It is shown in Roller details and the quotation picks it up as the shell OD. Nothing on the printed quotation says it was added. The costing itself keeps the enquired dia and the pipe length (face length + 70 mm).", tag: "auto" },
          { t: "Pipe ID", d: "Pipe OD − 2 × pipe thickness.", tag: "auto" },
          { t: "Pipe weight", d: "(Pipe OD − thickness) × thickness × 3.14 × 7.8 × length / 1,000,000.", tag: "typed" },
          { t: "Pipe cost", d: `Pipe weight × metal rate (Steel Rs ${steel}, Cast iron Rs ${ci}).`, tag: "typed" },
        ]} />
        <Section n="2" title="Metal of the pipe" sub="the first rule that applies decides; clicking Steel / Iron always overrides" rules={[
          { t: "Rule 1", d: "Pipe (and shaft) material written on the drawing." },
          { t: "Rule 2", d: "Drawing shows shrink-fitted hub/gudgeons → Steel." },
          { t: "Rule 3", d: "Drawing shows flanges and bolts → Cast iron." },
          { t: "Rule 4", d: "Dia 800 and above → Cast iron (about 90% of cases). Dia 1200–1500 is always Cast iron.", tag: "auto" },
          { t: "Rule 5", d: "Shell thickness above 60 mm is usually Cast iron, up to 60 mm Steel (a hint)." },
          { t: "Rule 6", d: "Below dia 800, Cast iron only in press / size press / touch / BDR / blind drill / suction rollers; any other roller is Steel." },
          { t: "Not decided", d: "Asked of the technical manager; the total stays NA until the metal is chosen.", tag: "ask" },
        ]} />
        <Section n="3" title="Hub/Gudgeons" sub="Steel pipe" rules={[
          { t: "Hub/Gudgeons weight", d: "Hub/Gudgeons table, next size up of pipe OD.", tag: "typed" },
          { t: "Hub/Gudgeons rate", d: `Hub/Gudgeons in Cast iron: Rs ${hub} per kg (own rate). In Steel: Rs ${steel}.`, tag: "typed" },
          { t: "Hub/Gudgeons cost", d: "Hub/Gudgeons weight × rate." },
        ]} />
        <Section n="4" title="Flange" sub="Cast iron pipe" rules={[
          { t: "Flange size", d: `Flange table, next size up of pipe OD (sizes: ${sizes}).`, tag: "typed" },
          { t: "Flange weight", d: "RAW weight only (the finished weight is not used), by flange size and bearing size.", tag: "typed" },
          { t: "Bearing size", d: "Last 2 digits of the bearing number (23248K → 48).", tag: "typed" },
          { t: "Wrong bearing number", d: `If that size is not in the flange table for the flange size, the standard bearing size is used (${std}) and a note asks the sales manager to confirm the bearing number.`, tag: "ask" },
          { t: "Flange metal and rate", d: "The flange is always C.S (cast steel), at Rs 100 per kg. A costing approved before this rule keeps the Cast iron rate it was made with.", tag: "typed" },
        ]} />
        <Section n="5" title="Shaft" sub="only when there are hub/gudgeons" rules={[
          { t: "When", d: "Only a roller with hub/gudgeons (Steel pipe) has a shaft costed. A Cast iron pipe takes flanges: no shaft is calculated, asked for or added, and the Shaft section fades." },
          { t: "Shaft OD", d: "From the enquiry or drawing, else the last 2 digits of the bearing number × 6.5 (23248K → 48 × 6.5 = 312).", tag: "typed" },
          { t: "Shaft weight", d: "OD × OD × 3.14 × 7.8 × shaft length / 4,000,000.", tag: "typed" },
          { t: "Shaft rate", d: "By the shaft OD: below 220 mm Rs 80; 220 mm and above Rs 95. A rate typed on the sheet wins.", tag: "typed" },
        ]} />
        <Section n="6" title="Value addition, coating, machining, other" rules={[
          { t: "Value addition", d: `${NEW_ROLL_MARGIN}% of (pipe + hub/gudgeons or flange + shaft), unless changed. A flange roller has no shaft in it.`, tag: "typed" },
          { t: "Coating cost", d: "Finished dia × face length × coating rate / 100. The rate is the rate card's Std (or Min); type your own to override.", tag: "typed" },
          { t: "Machining", d: `Machining table, next size up of finished dia (up to 150 uses 150; above ${mach[mach.length - 1]?.upTo ?? 1200} the largest size's cost is used).` },
          { t: "Sleeve, other charges", d: "Typed. If “other” is described but has no price, the total stays NA.", tag: "typed" },
          { t: "Total", d: "Pipe + hub/gudgeons or flange + shaft + value addition + coating + machining + sleeve + other. NA if any part is NA." },
        ]} />
      </div>

      <h3 className="mb-1.5 mt-6 text-[15px] font-bold">Job work</h3>
      <div className="space-y-3">
        <Section n="J" title="Re-coating, grinding, repair" rules={[
          { t: "Type of work", d: "Re-coating, grinding, repair, or a combination (7 options), from the enquiry.", tag: "typed" },
          { t: "Coating", d: "Finished dia × face length × rate / 100, rate from the rate card (Std or Min).", tag: "typed" },
          { t: "Grinding", d: "Rate per sq cm by roller type and dia from the grinding table.", tag: "typed" },
          { t: "Repair", d: "Repair table by type; for a shaft change the number of sides is never assumed (asked).", tag: "ask" },
          { t: "Quantity", d: "The cost is for one roller; with a quantity given the total for all is shown." },
        ]} />
      </div>

      <h3 className="mb-1.5 mt-6 text-[15px] font-bold">Quotation made from a costing</h3>
      <div className="space-y-3">
        <Section n="Q" title="What the quotation takes from the costing" rules={[
          { t: "Price each", d: "The costing's final price if one was typed, else its total." },
          { t: "Sizes and quantity", d: "Dia, face length, quantity and coating thickness come from the costing sheet; what was typed there wins over the enquiry." },
          { t: "Shell OD printed", d: "The pipe OD on the costing sheet + 15 mm, for every pipe. The quotation never says it was added.", tag: "auto" },
          { t: "Shell thickness printed", d: "The pipe thickness on the costing sheet (for a Cast iron pipe this already has the minimum and the +5 mm).", tag: "auto" },
          { t: "Manufactured with", d: "Choose M.S. Seamless Pipe or C.I. Pipe (C.I. Pipe is picked when the costing is Cast iron), or type your own." },
          { t: "Fitted with (flange)", d: "Option C.S Bolted Flange. Switched on when the costing is a Cast iron pipe, otherwise “+ put back”." },
          { t: "Your own lines", d: "“+ Add a line” adds any extra line under Manufacturing & Design Concept, printed exactly as typed; a cross removes it." },
          { t: "No calculation", d: "A quotation made directly never works out a price: the price each is what is typed, read from the enquiry, or brought in from the costing." },
          { t: "Roller and coating", d: "The same dropdown and the same picking rule as the costing, from the costing's rate card. If a costing exists, its roller line is used." },
          { t: "“BDR” in the roller name", d: "Never printed: “Press Top Roll - BDR” prints as “Press Top Roll”. Coating types and other text keep it." },
          { t: "Free text", d: "The opening and closing sentences, text blocks (under the greeting, under the table, after the terms, after the closing line) and text rows between rollers are all free to write." },
          { t: "Edit with AI", d: "“Edit this quotation with AI” opens a chat that changes the form; nothing is saved until Save." },
          { t: "PDF", d: "“Download PDF” saves the file to the computer; “PDF” only opens it." },
        ]} />
      </div>

      <h3 className="mb-1.5 mt-6 text-[15px] font-bold">Always</h3>
      <div className="space-y-3">
        <Section n="★" title="For every costing" rules={[
          { t: "Nothing is assumed", d: "A value not on the enquiry, the drawing or a rule is NA (red) and listed under Missing with who to ask." },
          { t: "Typed values win", d: "Any value on the sheet can be typed over, including the weights, sizes, bearing size and metal rates; clearing the box returns to the automatic value." },
          { t: "Tables are versioned", d: "A change to a table makes a new version; a costing approved earlier keeps the version it was made with." },
          { t: "Approval", d: "Only the MD or an admin marks a costing as approved; any later edit puts it back to draft." },
          { t: "Several roller lines", d: "Each line has its own costing and its own type of work. The summary page totals them, and Make quotation uses every line." },
        ]} />
      </div>
    </>
  );
}
