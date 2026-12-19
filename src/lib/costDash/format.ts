/** Indian digit grouping (1,56,800). Weights 2 decimals, costs 2 decimals when not whole. */
export const fmt = (x: number | null | undefined, d?: number): string =>
  typeof x === "number" && Number.isFinite(x) ? x.toLocaleString("en-IN", { minimumFractionDigits: d ?? (x % 1 ? 2 : 0), maximumFractionDigits: d ?? 2 }) : "NA";
export const rs = (x: number | null | undefined) => (typeof x === "number" ? "Rs " + fmt(Math.round(x)) : "NA");
