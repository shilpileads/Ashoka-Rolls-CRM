/** Smart company-name matching for the browser: "mp board", "m p board" and "M.P. Board" all find "M.P BOARD AND PAPER MILL"; dots, spaces, dashes and "&" vs "and" never matter. */
export const squash = (s: string) => s.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]/g, "");
export const nameWords = (s: string) => {
  const raw = s.toLowerCase().replace(/&/g, " and ").split(/[^a-z0-9]+/).filter(Boolean), out: string[] = [];
  for (const w of raw) { const last = out[out.length - 1]; if (w.length === 1 && last && last.length <= 2 && out.length && last.length < 3) out[out.length - 1] = last + w; else out.push(w); }
  return out;
};

/** The names that match what was typed, best first; names that tie keep the order given. */
export function matchNames<T extends { name: string }>(list: T[], q: string, limit = 60): T[] {
  const qw = nameWords(q), qs = squash(q);
  if (!qs) return list.slice(0, limit);
  const scored: { c: T; s: number; i: number }[] = [];
  list.forEach((c, i) => {
    const sq = squash(c.name), w = nameWords(c.name);
    const wordHit = qw.length > 0 && qw.every((t) => w.some((x) => x.startsWith(t)));
    const runHit = sq.includes(qs);
    if (!wordHit && !runHit) return;
    const exact = qw.filter((t) => w.includes(t)).length;
    scored.push({ c, i, s: (sq.startsWith(qs) ? 0 : wordHit ? 1 : 2) * 40 + (qw.length - exact) * 2 + (qw[0] && w[0] === qw[0] ? 0 : 1) });
  });
  return scored.sort((a, b) => a.s - b.s || a.i - b.i).slice(0, limit).map((x) => x.c);
}
