// A kept version of a costing and the figures it is compared on. Pure: used by the screen and testable on its own.
/** What a quotation (or a revision of it) quoted for this roller. */
export interface QuotedPrice { no: string; revision: number; date: string; price: number }
export interface CostVersion {
  id: number; label: string; note: string | null; at: string; by: string | null; original: boolean;
  inputs: object; typed: string[]; result: object; total: number | null; finalPrice: number | null;
}
/** The section of the costing sheet a figure belongs to. */
export type Section = "main" | "pipe" | "hub" | "flange" | "shaft" | "margin" | "coating" | "machining" | "other" | "total" | "grinding" | "repair";
export interface VersionRow { sec: Section; label: string; value: number | string | null; strong?: boolean }

type Any = Record<string, unknown> & { parts?: { key: string; label: string; value: number | null }[] };
const n = (x: unknown): number | null => (typeof x === "number" && Number.isFinite(x) ? x : null);

/** The same rows in the same order for every version of one kind of costing, so any two line up. */
export function versionRows(kind: "new_roll" | "job_work", inputs: object, result: object): VersionRow[] {
  const i = inputs as Any, r = result as Any;
  const part = (k: string) => n(r.parts?.find((p) => p.key === k)?.value);
  const total = n(r.total);
  const price = n(i.finalPrice) ?? total;
  const row = (sec: Section, label: string, value: number | string | null, strong?: boolean): VersionRow => ({ sec, label, value, strong });
  const money = (sec: Section, label: string, v: number | null) => row(sec, label, v == null ? null : Math.round(v));
  const end = [
    row("total", "Costing total, one roller", total == null ? null : Math.round(total), true),
    row("total", "Final price", price == null ? null : Math.round(price), true),
    row("total", "Final price above (+) or below (−) costing", price == null || total == null ? null : Math.round(price) - Math.round(total)),
  ];
  const sizes = [row("main", "Finished dia (mm)", n(i.dia)), row("main", "Face length (mm)", n(i.fl)), row("main", "Quantity", n(i.qty))];
  if (kind === "job_work") {
    const on = (r.flags as unknown as boolean[] | undefined) ?? [true, true, true];   // only the work that is part of the job
    const part1 = (k: number, v: number | null) => (on[k] ? v : null);
    return [
      ...sizes,
      row("coating", "Coating rate", part1(0, n(r.coatRate))), money("coating", "Re-coating cost", part("recoating")),
      row("grinding", "Grinding rate", part1(1, n(r.grindRate))), money("grinding", "Grinding cost", part("grinding")),
      row("repair", "Repair rate", part1(2, n(r.repairRate))), row("repair", "Repair sides", part1(2, n(r.sides))), money("repair", "Repair cost", part("repair")),
      ...end,
    ];
  }
  const steel = (r.decided as { pipe?: string } | undefined)?.pipe === "Steel", casting = part("casting");
  return [
    ...sizes,
    row("pipe", "Pipe metal", (r.decided as { pipe?: string } | undefined)?.pipe || null), row("pipe", "Pipe OD (mm)", n(r.od)), row("pipe", "Pipe thickness (mm)", n(r.pt)), row("pipe", "Pipe length (mm)", n(r.pipeLen)),
    row("pipe", "Pipe weight (kg)", n(r.pipeWeight)), row("pipe", "Pipe rate (Rs/kg)", n(r.pipeRate)), money("pipe", "Pipe cost", part("pipe")),
    row("hub", "Hub weight (kg)", n(r.hubWeight)), row("hub", "Hub rate (Rs/kg)", n(r.hubRate)), money("hub", "Hub cost", steel ? casting : null),
    row("flange", "Flange weight (kg)", n(r.flangeWeight)), row("flange", "Flange rate (Rs/kg)", n(r.flangeRate)), money("flange", "Flange cost", steel ? null : casting),
    row("shaft", "Shaft dia (mm)", n(r.shaftOd)), row("shaft", "Shaft length (mm)", n(r.shaftLen ?? i.shaftLen)), row("shaft", "Shaft weight (kg)", n(r.shaftWeight)), row("shaft", "Shaft rate (Rs/kg)", n(r.shaftRate)), money("shaft", "Shaft cost", part("shaft")),
    row("margin", "Value addition %", n(i.marginPct)), money("margin", "Value addition (Rs)", part("margin")),
    row("coating", "Coating", (r.coating as string | null) ?? null), row("coating", "Coating thickness (mm)", n(r.coatThk)), row("coating", "Coating rate (Rs/sq cm)", n(r.coatRate)), money("coating", "Coating cost", part("coating")),
    money("machining", "Machining", part("machining")),
    row("other", "Sleeve and other charges", (n(r.sleeveCost) ?? 0) + (n(r.otherAmount) ?? 0)),
    ...end,
  ];
}

/** Two sets of inputs are the same whatever order their boxes are listed in. */
export function stable(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(stable).join(",")}]`;
  if (x && typeof x === "object") return `{${Object.keys(x).filter((k) => (x as Record<string, unknown>)[k] !== undefined).sort().map((k) => JSON.stringify(k) + ":" + stable((x as Record<string, unknown>)[k])).join(",")}}`;
  return JSON.stringify(x ?? null);
}
