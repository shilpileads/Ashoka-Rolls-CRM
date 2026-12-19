import { query } from "./db";
import { WORK_KINDS } from "./rollSpec";

export interface RollOptions {
  own: string[];       // roller names from your rate card
  rateRows: Record<string, { coating: string; thickness: string | null; hardness: string | null; section: string | null }[]>; // every coating the rate card lists for a roller
  ownByWork: { work: string; names: string[] }[]; // the same names grouped as the rate card groups them (Recoating, Grinding, Repair)
  client: string[];    // names the clients used that are not on your list
  coatings: string[];
  ourCoat: Record<string, string[]>; // roller name -> the coating(s) your rate card uses for it
  workKinds: string[];
  rate: Record<string, { coating: string | null; thickness: string | null; hardness: string | null }>;
}

/** Everything the roll form offers in its dropdowns. Your own names always stay separate from the client-given ones. */
export async function getRollOptions(): Promise<RollOptions> {
  const rc = await query<{ work_type: string | null; section: string | null; roll_type: string | null; coating: string | null; thickness: string | null; hardness: string | null }>(
    "SELECT work_type, section, roll_type, coating, thickness, hardness FROM rate_card WHERE roll_type IS NOT NULL ORDER BY id");
  const ownByWork: { work: string; names: string[] }[] = [];
  const rateRows: RollOptions["rateRows"] = {};
  const own: string[] = [], rate: RollOptions["rate"] = {}, ourCoat: Record<string, string[]> = {};
  for (const r of rc) {
    const n = (r.roll_type ?? "").trim();
    if (!n) continue;
    if (!own.some((x) => x.toLowerCase() === n.toLowerCase())) own.push(n);
    const w = (r.work_type ?? "Other").trim() || "Other";
    let g = ownByWork.find((x) => x.work === w); if (!g) { g = { work: w, names: [] }; ownByWork.push(g); }
    if (!g.names.some((x) => x.toLowerCase() === n.toLowerCase())) g.names.push(n);
    const cc = (r.coating ?? "").trim();
    if (cc && cc.toUpperCase() !== "NA") { rateRows[n] = rateRows[n] ?? []; if (!rateRows[n].some((x) => x.coating === cc)) rateRows[n].push({ coating: cc, thickness: r.thickness, hardness: r.hardness, section: r.section }); }
    if (cc) { ourCoat[n] = ourCoat[n] ?? []; if (!ourCoat[n].includes(cc)) ourCoat[n].push(cc); }
    if (!rate[n]) rate[n] = { coating: r.coating, thickness: r.thickness, hardness: r.hardness };
  }
  const extra = await query<{ kind: string; name: string }>("SELECT kind, name FROM roll_options ORDER BY name");
  const client = extra.filter((x) => x.kind === "roller" && !own.some((o) => o.toLowerCase() === x.name.toLowerCase())).map((x) => x.name);
  const coatings = [...new Set(rc.filter((r) => (r.work_type ?? "").toLowerCase() === "recoating").map((r) => (r.coating ?? "").trim()).filter((c) => c && c.toUpperCase() !== "NA"))];
  const workKinds = [...WORK_KINDS, ...extra.filter((x) => x.kind === "work").map((x) => x.name)];
  return { own, ownByWork, rateRows, client, coatings, ourCoat, workKinds, rate };
}
