// Industry of a company, guessed from its name. Order matters: the first rule that fits wins.
export const INDUSTRIES = ["Paper & Board", "Printing & Publishing", "Packaging", "Textiles", "Steel & Metals", "OEM / Machinery", "Plastics, Rubber & Chemicals", "Other"] as const;
export type Industry = (typeof INDUSTRIES)[number];

const RULES: [Industry | null, RegExp][] = [
  // makers of paper-mill machinery sell to the mills: they are OEMs, not paper mills
  ["OEM / Machinery", /\b(paper|pulp)\s*(machine|machines|machinery|tech|engineers?|engineering|consultants?)\b|\bpapertech\b|\bpaptech\b|\bmachinery\b|\bmachines?\b|\bmachine tools?\b|\bengineering\b|\bengineers?\b|\bautomation\b|\bequipments?\b|\bfabricators?\b|\bmanugraph\b|\bmanroland\b|\bgoss\b|\bprimetals\b|\bdanieli\b|\bcockerill\b|\bsms\b|\bpumps?\b|\bbearings?\b|\belectricals?\b|\bdrives\b|\bcasting\b|\bworks\b/i],
  ["Steel & Metals", /\b(steel|steels|ispat|tinplate|strips?|coils?|coated|galva\w*|metals?|metalex|alloys?|wires?|tubes?|pipes?|iron|forg\w*|foundry|stainless|jindal|jsw|rimjhim|tata)\b/i],
  ["Textiles", /\b(textiles?|denims?|yarns?|spinning|fabrics?|garments?|weav\w*|cotton|knit\w*|hosiery|apparels?|dyeing|processors?)\b/i],
  ["Printing & Publishing", /\b(print|printer|printers|printing|printograph|press|offset|graphics?|graph|publication|publications|publishing|publishers|prakashan|media|news|newspapers?|times|express|jagran|bhaskar|patrika|ujala|khabar|samachar|dainik|digitech|gravure|labels?|stationery|books?|diaries|calendars?|seshaasai|jyothy|chronicle|kesari|lipi)\b/i],
  ["Paper & Board", /\b(packaging|packing|pack|packs|packman|carton|cartons|containers?|laminat\w*|flexi\w*|pouch\w*|corrugat\w*|boxes|box)\b/i],
  [null, /\b(polymers?|plastics?|polytech|polyfilms?|chemicals?|rubber|synthetics?|resins?|films?|polypack|petrochem\w*)\b/i],
  ["Paper & Board", /\b(paper|papers|kraft|tissue|tissues|board|boards|pulp|newsprint|duplex|craft|mill|mills|fibers?|fibres?)\b/i],
  ["OEM / Machinery", /\b(rolls?|rollers?|manufacturers?|industries|technologies|technology|tech|systems|projects?|enterprises?|international)\b/i],
];

export function guessIndustry(name: string): Industry | null {
  const n = name.toLowerCase().replace(/[()&.,/\\-]/g, " ").replace(/\s+/g, " ");
  for (const [ind, re] of RULES) if (re.test(n)) return ind;
  return null;
}
