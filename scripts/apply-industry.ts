// Tags every company with an industry: name rules first, then hand decisions for the names the rules get wrong or cannot read.
import { getDb } from "../src/lib/db";
import { guessIndustry, type Industry } from "../src/lib/industry";
import { mergeClients } from "../src/lib/tally";

const P: Industry = "Paper & Board", PR: Industry = "Printing & Publishing", PK: Industry = "Packaging", TX: Industry = "Textiles",
  ST: Industry = "Steel & Metals", OEM: Industry = "OEM / Machinery", PL = "Plastics, Rubber & Chemicals" as Industry, OT = "Other" as Industry;

const HAND = new Map<number, Industry>();
const set = (ind: Industry, ...ids: number[]) => ids.forEach((i) => HAND.set(i, ind));
// the rules read these as printers / OEMs, but they are something else
set(P, 475, 544, 392, 258, 268);                                  // BILT Graphic Paper, N R Agarwal, Shreyans x2, Siddheshwari Industries
set(PK, 2, 346, 132, 322, 381, 498, 531, 436, 243, 400, 409, 328, 410, 524, 11, 298, 304); // print-packs, Ambica, Techpak, VM Can, Wellpack, KraftPack, packagings
set(ST, 964, 73);                                                  // Roofings rolling mills, Dwarakpati Smelters
set(OEM, 960, 453, 454, 594, 150, 356, 329, 114, 280, 959, 528, 587, 632, 634, 425, 442);
set(OT, 179, 4, 16, 17, 351, 69, 60, 82, 363, 87, 93, 121, 129, 130, 538, 172, 184, 565, 227, 242, 596, 601, 292, 578, 342, 344, 630, 625, 628, 897, 212, 214, 437, 431, 606, 607, 961, 966, 1, 28);
set(PR, 563, 341, 451, 456, 497, 510, 549, 379, 958, 551, 969, 970, 971, 426, 95, 53, 190);
set(P, 47, 308, 250, 175, 339, 171, 289, 380, 468);
set(PL, 137, 387, 965, 354, 42, 903);
set(TX, 52);

(async () => {
  const db = await getDb();
  // duplicates created from enquiry subjects
  for (const [from, into] of [[970, 969], [971, 550]] as const) {
    const a = (await db.query("SELECT 1 FROM clients WHERE id=$1", [from])).rows.length, b = (await db.query("SELECT 1 FROM clients WHERE id=$1", [into])).rows.length;
    if (a && b) { await mergeClients(from, into); console.log(`merged #${from} -> #${into}`); }
  }
  await db.query("ALTER TABLE clients ADD COLUMN IF NOT EXISTS industry_src text");
  const rows = (await db.query<{ id: number; name: string; industry: string | null; industry_src: string | null }>(
    "SELECT id, name, industry, industry_src FROM clients WHERE NOT hidden AND NOT not_a_company")).rows;
  const tally = new Map<string, number>();
  let skipped = 0;
  for (const r of rows) {
    if (r.industry && r.industry_src === "manual") { skipped++; continue; }
    const ind = HAND.get(r.id) ?? guessIndustry(r.name) ?? OT;
    await db.query("UPDATE clients SET industry=$2, industry_src='auto' WHERE id=$1", [r.id, ind]);
    tally.set(ind, (tally.get(ind) ?? 0) + 1);
  }
  console.log("manual kept:", skipped);
  console.log([...tally.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k}: ${n}`).join("\n"));
  process.exit(0);
})();
