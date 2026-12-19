// Tests the typed-quotation reader on different ways of saying it. Nothing is saved. Run: npx tsx scripts/eval-quote-ai.ts
import { specFromWords, needsOf } from "../src/lib/quoteAI";
const CASES = [
  "quote for Star Paper Mills Saharanpur recoat 1 press top roll plain ash rock 630 x 2900 rate 8, from ghaziabad",
  "Sahota papers kashipur - 2 nos wire roll ceramic 320 x 3500 recoating, minimum rate, delivery 3 weeks",
  "make quotation for KR Pulp: grinding of combination roll 500 x 4200 qty 2 at 2.5 per sq cm",
  "NR Agarwal felt roll recoating ash nite 300x3000 and tambour roll recoating 400 x 3200, std rate, payment 50% advance",
  "quotation Parason Machinery new press felt roll price 5,80,000 each qty 2 delivery 12 weeks",
  "Padmavati Pulp & Paper Mills wire roll recoat with ceramic dia 600 fl 4200 rate 22",
];
(async () => {
  for (const c of CASES) {
    const out: string[] = [];
    for (let i = 0; i < 2; i++) {
      const s = await specFromWords(c);
      const needs = await needsOf(s);
      out.push(JSON.stringify({ co: s.company, unit: s.unit, d: s.delivery, pay: s.payment, lines: s.lines.map((l) => [l.work, l.roller, l.coating, l.dia, l.fl, l.qty, l.rate, l.price]), needs: needs.map((n) => n.q.slice(0, 50)) }));
    }
    console.log(c.slice(0, 70) + "\n  " + out[0] + "\n  " + (out[0] === out[1] ? "(same both times)" : "DIFFERENT: " + out[1]));
  }
  process.exit(0);
})();
