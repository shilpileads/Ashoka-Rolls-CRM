import type { JobOption, Tables } from "./types";
import { JOB_OPTIONS } from "./types";

/** The text parser from spec section 7. It is a FALLBACK: the saved enquiry's structured fields are used first, and this only fills what is still missing. Never invents: no match = null / "". */
export interface Parsed {
  client: string; work: "" | "New Roll" | "Job Work";
  recoat: boolean; grind: boolean; repair: boolean;
  dia: number | null; fl: number | null; qty: number | null; salesManager: string;
  bearingNo: string; coatThk: number | null; shaftOd: number | null; shaftLen: number | null;
  sides: number | null; cambering: string; line: number | null; otherWhat: string;
}

const norm = (x: string) => x.toLowerCase().replace(/rollers?/g, "roll");
const numOrNull = (s: string | undefined) => (s != null && s !== "" && Number.isFinite(+s) ? +s : null);

/** The rate card line the enquiry text points to: words of the roller name found as whole words (2 or more, or 1 when the name has 2 or fewer words), +0.5 when the coating name appears ("ebonite" counts for Ash Nite). Highest score wins, first listed wins ties. */
export function matchLine(text: string, T: Tables): number | null {
  const low = norm(text);
  let best = -1, bi: number | null = null;
  T.rateCard.forEach((r, i) => {
    const toks = norm(r.roller).replace(/roll/g, "").split(/[^a-z]+/).filter((w) => w.length >= 2 && w !== "with" && w !== "coating");
    if (toks.includes("plain") && !/\bplain\b/.test(low)) return;   // a "Plain" roller line is asked for by that word: a press roll with no "plain" is the BDR one
    const base = toks.filter((w) => new RegExp("\\b" + w + "\\b").test(low)).length;
    // the client's own words for the rubber: nitrile / NBR / Elapress are Ash Nite (only counts when the roller's own name is in the text too, so a Felt Roll is never picked just for a nitrile mention)
    const alias = r.coating === "Ash Nite" && /\b(nitrile|nbr|elapress|ebonite)\b/.test(low);
    let sc = base + (alias && base >= 1 ? 1 : 0);
    // the section word counts when the text says it too and the roller's own name does not carry it: "Press Felt Roll" is the Felt Roll of the Press section, not a press roll
    const secWords = (r.section ?? "").toLowerCase().split(/[^a-z]+/).filter((w) => w.length >= 3);
    if (base >= 1 && secWords.length && !secWords.some((w) => toks.includes(w)) && secWords.every((w) => new RegExp("\\b" + w + "\\b").test(low))) sc += 0.75;
    if (sc >= 2 || (sc >= 1 && toks.length <= 2)) {
      if (r.coating && (low.indexOf(r.coating.toLowerCase()) > -1 || (/ebonite/.test(low) && r.coating === "Ash Nite") || alias)) sc += 0.5;
      if (sc > best) { best = sc; bi = i; }
    }
  });
  // "BDR" (blind drilled) is a roller type of its own: when that is all the text says, take the BDR line of the rate card (top and bottom BDR rollers carry the same coating and rates)
  if (bi == null && /\b(bdr|blind\s*drill\w*)\b|\(\s*b\.?\s?d\.?\s*\)/.test(low)) { const k = T.rateCard.findIndex((r) => /\bbdr\b/i.test(r.roller)); if (k >= 0) bi = k; }
  return bi;
}

export function jobOptionFrom(recoat: boolean, grind: boolean, repair: boolean): JobOption | null {
  if (!recoat && !grind && !repair) return null;
  const k = JOB_OPTIONS.findIndex((o) => o[1] === recoat && o[2] === grind && o[3] === repair);
  return k < 0 ? null : (k as JobOption);
}

export function parseEnquiryText(t: string, T: Tables): Parsed {
  const segs = t.split(/\s*(?:[-–;|\n]|\s-\s)\s*/).map((x) => x.trim()).filter(Boolean);
  let client = segs.find((x) => /paper|mill|pulp|board|industr|ltd|limited|fibre|foil/i.test(x)) ?? "";
  if (client) client = client.replace(/^(client|party|m\/s\.?)\s*[:\-]?\s*/i, "").replace(/\b\w/g, (c) => c.toUpperCase());
  const recoat = /re-?coat|recoat|re-?rubber|rubberi[sz]|re-?cover|recover/i.test(t);
  const grind = /grind/i.test(t);
  const repair = /repair|shaft change|bearing (seat|sheet)|journal/i.test(t);
  const job = recoat || grind || repair || /job ?work/i.test(t);
  const work = job ? "Job Work" : /\bnew\b|manufactur|fabricat/i.test(t) ? "New Roll" : "";
  let dia: number | null = null, fl: number | null = null;
  const d = t.match(/(\d{2,4})\s*(?:mm)?\s*[x×*]\s*(\d{3,5})/i);
  if (d) { dia = +d[1]; fl = +d[2]; }
  else { const a = t.match(/dia\w*\s*[:\-]?\s*(\d+)/i), b = t.match(/(?:\bfl\b|face(?:\s*length)?)\s*[:\-]?\s*(\d+)/i); dia = numOrNull(a?.[1]); fl = numOrNull(b?.[1]); }
  const sm = t.match(/sales\s*\w+\s*[-:]?\s*([A-Za-z][A-Za-z.]*(?:\s[A-Z][A-Za-z.]*)?)/i);
  const q = t.match(/(?:qty|quantity)\s*[:\-]?\s*(\d+)/i) || t.match(/(\d+)\s*(?:nos|pcs|rollers?)\b/i);
  const bn = t.match(/bearing\s*(?:no\.?|number)?\s*[:\-]?\s*(\d{4,6})/i);
  const th = t.match(/coating\s*thickness\s*[:\-]?\s*(\d+(?:\.\d+)?)/i);
  const so = t.match(/shaft\s*(?:od|dia)\w*\s*[:\-]?\s*(\d+)/i), sl = t.match(/shaft\s*length\s*[:\-]?\s*(\d+)/i);
  const sides = /both\s*sides?|two\s*sides?|2\s*sides?/i.test(t) ? 2 : /one\s*side|single\s*side|1\s*side/i.test(t) ? 1 : null;
  const cm = t.match(/camber\w*\s*[:\-]?\s*([\w.]+(?:\s?mm)?)/i);
  const other = /bearing\s*housing|bracket/i.test(t) ? "Bearing housing & bracket, " + (/one pair|1 pair/i.test(t) ? "1 pair" : "pair") : "";
  return {
    client, work, recoat, grind, repair, dia, fl, qty: numOrNull(q?.[1]),
    salesManager: sm ? sm[1].replace(/\b\w/g, (c) => c.toUpperCase()) : "",
    bearingNo: bn ? bn[1] : "", coatThk: numOrNull(th?.[1]), shaftOd: numOrNull(so?.[1]), shaftLen: numOrNull(sl?.[1]),
    sides, cambering: cm ? cm[1] : "", line: matchLine(t, T), otherWhat: other,
  };
}
