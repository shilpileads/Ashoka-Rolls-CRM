// Period presets for the dashboard. Dates are inclusive, 'YYYY-MM-DD'. Financial year runs April-March.
export interface Period { key: string; label: string; from: string | null; to: string | null }

const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const eom = (y: number, m: number) => new Date(y, m + 1, 0);

export function fyStart(d: Date) { return d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; }
const fyLabel = (s: number) => `FY ${s}-${String((s + 1) % 100).padStart(2, "0")}`;

export function periodOptions(today = new Date()): { key: string; label: string }[] {
  const out = [
    { key: "all", label: "All time" },
    { key: "m0", label: "This month" },
    { key: "m1", label: "Last month" },
    { key: "mm2", label: "This and last month" },
    { key: "mm3", label: "Last 3 months" },
    { key: "q0", label: "This quarter" },
    { key: "fy0", label: `This financial year (${fyLabel(fyStart(today))})` },
    { key: "fy1", label: `Last financial year (${fyLabel(fyStart(today) - 1)})` },
    { key: "l12", label: "Last 12 months" },
  ];
  for (let y = today.getFullYear(); y >= 2019; y--) out.push({ key: `y${y}`, label: `Calendar year ${y}` });
  return out;
}

export function resolvePeriod(key: string | undefined, today = new Date(), custom?: { from?: string; to?: string; months?: string[] }): Period {
  const k = key || "fy0";
  if (k === "ms") { // any number of whole months, ticked together: "2026-10,2026-08"
    const ms = (custom?.months ?? []).filter((x) => /^\d{4}-\d{2}$/.test(x)).sort();
    if (!ms.length) return { key: "all", label: "All time", from: null, to: null };
    const nm = (v: string) => new Date(parseInt(v.slice(0, 4), 10), parseInt(v.slice(5), 10) - 1, 1).toLocaleDateString("en-GB", { month: "short", year: "numeric" });
    const last = ms[ms.length - 1];
    return { key: k, label: ms.length <= 3 ? ms.map(nm).join(" + ") : `${ms.length} months`, from: `${ms[0]}-01`, to: iso(eom(parseInt(last.slice(0, 4), 10), parseInt(last.slice(5), 10) - 1)) };
  }
  if (k === "custom") {
    const ok = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null);
    const from = ok(custom?.from), to = ok(custom?.to);
    return { key: k, label: "Custom range", from, to };
  }
  const y = today.getFullYear(), m = today.getMonth();
  const days = /^d(\d+)$/.exec(k);
  if (days) {
    const n = parseInt(days[1], 10);
    return { key: k, label: `Last ${n} days`, from: iso(new Date(y, m, today.getDate() - (n - 1))), to: iso(today) };
  }
  const span = /^mm(\d)$/.exec(k); // this month and the (n-1) before it
  if (span) {
    const n = parseInt(span[1], 10);
    return { key: k, label: n === 2 ? "This and last month" : `Last ${n} months`, from: iso(new Date(y, m - (n - 1), 1)), to: iso(eom(y, m)) };
  }
  const month = /^m(\d{4})-(\d{2})$/.exec(k);
  if (month) {
    const yy = parseInt(month[1], 10), mm = parseInt(month[2], 10) - 1;
    const name = new Date(yy, mm, 1).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
    return { key: k, label: name, from: iso(new Date(yy, mm, 1)), to: iso(eom(yy, mm)) };
  }
  const fyN = /^fy(\d{4})$/.exec(k);
  if (fyN) {
    const st = parseInt(fyN[1], 10);
    return { key: k, label: `FY ${st}-${String((st + 1) % 100).padStart(2, "0")}`, from: `${st}-04-01`, to: `${st + 1}-03-31` };
  }
  const label = periodOptions(today).find((o) => o.key === k)?.label ?? "All time";
  switch (k) {
    case "all": return { key: k, label, from: null, to: null };
    case "m0": return { key: k, label, from: iso(new Date(y, m, 1)), to: iso(eom(y, m)) };
    case "m1": return { key: k, label, from: iso(new Date(y, m - 1, 1)), to: iso(eom(y, m - 1)) };
    case "q0": { const q = Math.floor(m / 3) * 3; return { key: k, label, from: iso(new Date(y, q, 1)), to: iso(eom(y, q + 2)) }; }
    case "fy0": { const s = fyStart(today); return { key: k, label, from: `${s}-04-01`, to: `${s + 1}-03-31` }; }
    case "fy1": { const s = fyStart(today) - 1; return { key: k, label, from: `${s}-04-01`, to: `${s + 1}-03-31` }; }
    case "l12": return { key: k, label, from: iso(new Date(y, m - 11, 1)), to: iso(today) };
    default: {
      const yy = /^y(\d{4})$/.exec(k);
      if (yy) return { key: k, label, from: `${yy[1]}-01-01`, to: `${yy[1]}-12-31` };
      return { key: "all", label: "All time", from: null, to: null };
    }
  }
}
