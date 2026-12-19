/** Which of our units should quote a company: the unit its invoices actually came from, else where we are recorded as serving it from, else where it is, else the unit used last time. */
export interface UnitLite { id: number; name: string }
export interface ClientWhere { serviced_from?: string | null; state?: string | null; city?: string | null; address?: string | null; name?: string | null }

const NORTH = /uttar pradesh|\bu\.?p\.?\b|delhi|haryana|punjab|uttarakhand|uttaranchal|himachal|jammu|kashmir|rajasthan|chandigarh|bihar|jharkhand|west bengal|odisha|orissa|assam|ghaziabad|noida|saharanpur|muzaffarnagar|yamuna ?nagar|meerut|lucknow|kanpur|bareilly|moradabad|amroha|rampur|dehradun|haridwar|roorkee|kashipur|rudrapur|ludhiana|jalandhar|panipat|sonipat|karnal|kurukshetra|ambala|jagadhri|faridabad|gurgaon|gurugram|kolkata|jhargram|khatima|khatema|sitarganj|bazpur|kashipur|jaspur|laksar|shamli|hapur|bulandshahr|gajraula|mawana|pilibhit|bijnor|najibabad|kotdwar/i;
const WEST = /gujarat|ahmedabad|kheda|vapi|surat|vadodara|baroda|rajkot|maharashtra|mumbai|pune|madhya pradesh|goa|karnataka|tamil|kerala|andhra|telangana|chhattisgarh/i;

export function suggestUnit(units: UnitLite[], c: ClientWhere, lastUnitId: number | null, invoices: { unit_id: number | null; n: number }[] = []): { id: number | null; why: string } {
  const find = (re: RegExp) => units.find((u) => re.test(u.name));
  // what really happened beats what was written down: the unit most of this company's invoices came from
  const inv = invoices.filter((x) => x.unit_id != null && units.some((u) => u.id === x.unit_id)).sort((a, b) => b.n - a.n);
  if (inv.length && (inv.length === 1 || inv[0].n > inv[1].n)) {
    const u = units.find((x) => x.id === inv[0].unit_id)!, tot = inv.reduce((s, x) => s + x.n, 0);
    return { id: u.id, why: `${inv[0].n === tot ? "all" : "most (" + inv[0].n + " of " + tot + ")"} of this company's invoices came from ${u.name.replace(/^unit-?\s*\d+\s*/i, "")}` };
  }
  const north = find(/ghaziabad|\bup\b|uttar/i), west = find(/kheda|ahmedabad|gujarat/i);
  const sf = (c.serviced_from ?? "").toLowerCase();
  if (north && /ghaziabad/.test(sf)) return { id: north.id, why: "we already serve this company from Ghaziabad" };
  if (west && /(ahmedabad|kheda|gujarat)/.test(sf)) return { id: west.id, why: "we already serve this company from Ahmedabad" };
  const where = [c.state, c.city, c.address, c.name].filter(Boolean).join(" ");
  if (WEST.test(where) && west) return { id: west.id, why: `the company is in the west (${[c.city, c.state].filter(Boolean).join(", ") || "from its address"})` };
  if (NORTH.test(where) && north) return { id: north.id, why: `the company is in the north (${[c.city, c.state].filter(Boolean).join(", ") || "from its name or address"})` };
  const last = lastUnitId ? units.find((u) => u.id === lastUnitId) : undefined;
  if (last) return { id: last.id, why: "the last quotation to this company came from this unit" };
  return { id: units[0]?.id ?? null, why: "no location on record for this company, so the usual unit" };
}
