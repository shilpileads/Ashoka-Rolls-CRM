import { fuzzyCompanies } from "@/lib/fuzzy";

export const dynamic = "force-dynamic";

/**
 * GET ?q=kail -> up to 10 companies that match what is being typed, the smart way: typos ("kailsh"), words in any order, the letters run together ("kailash devi" finds KAILASHIDEVI),
 * initials ("wkp"), the city or state, a saved alias, a GST number, or the name of one of the company's people.
 */
export async function GET(req: Request) {
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 60);
  if (!q) return Response.json({ items: [] });
  const found = await fuzzyCompanies(q, 10);
  // when some names carry every word typed, the loose look-alikes are left out ("S R Mittal" does not offer "S R International")
  const flat = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");
  const want = q.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 3);
  const right = want.length ? found.filter((c) => want.every((w) => flat(c.name).includes(w))) : [];
  return Response.json({ items: (right.length ? right : found).map(({ id, name, in_tally, city, state, via }) => ({ id, name, in_tally, city, state, via })) });
}
