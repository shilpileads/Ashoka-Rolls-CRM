/**
 * The roller's name when a drawing has been read: the drawing's own name ("M.G. Touch Roll (PM-3)") without its bracket, plus any short capital-letter code
 * from the requirement that the drawing does not carry ("BDR"), placed before the word Roll: "M.G. Touch BDR Roll".
 */
/**
 * Which rate-card roller names a roller on a job means: the exact name; else every rate-card name that carries all its words ("BDR Roll" → the BDR press rolls);
 * else the capital-letter code alone ("Touch BDR Roll" is not a press roll, but BDR still says which coatings apply).
 */
export function rateKeysFor(keys: string[], roller: string): string[] {
  const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
  const exact = keys.filter((k) => norm(k) === norm(roller));
  if (exact.length || !roller.trim()) return exact;
  const toks = (x: string) => x.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const has = (ws: string[]) => keys.filter((k) => { const t = toks(k); return ws.every((w) => t.includes(w)); });
  const words = toks(roller).filter((w) => w !== "roll" && w !== "rolls");
  const all = words.length ? has(words) : [];
  if (all.length) return all;
  const codes = (roller.match(/\b[A-Z]{2,5}\b/g) ?? []).map((c) => c.toLowerCase());
  return codes.length ? has(codes) : [];
}

export function drawnRollerName(fromDrawing: string, typed: string): string {
  const drawn = fromDrawing.replace(/\s*\([^)]*\)\s*$/, "").trim();
  const words = drawn.toLowerCase().split(/[^a-z0-9]+/);
  // a code is written in capitals ("BDR") or is a known one in any case ("Bdr", "bdr")
  const KNOWN = ["bdr"];
  const codes = (typed.match(/\b[A-Za-z]{2,5}\b/g) ?? []).filter((w) => (w === w.toUpperCase() || KNOWN.includes(w.toLowerCase())) && !words.includes(w.toLowerCase())).map((w) => w.toUpperCase());
  const parts = drawn.split(/\s+/);
  const last = /^rolls?$/i.test(parts[parts.length - 1]) ? (parts.pop() as string) : "";
  return [...parts, ...codes, last].filter(Boolean).join(" ");
}
