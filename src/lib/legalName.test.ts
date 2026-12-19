import { test } from "node:test";
import assert from "node:assert/strict";
import { legalFromMessage } from "./legalName";

const MSG = `New BDR Press rolls -02Nos Qty
Size 1250Dia.X4100mm 
Shell thickness 110mm
Bearing No. 23276k
Party: Dev Bhoomi paper Pvt Ltd.

GST No - 05AAECD9981C1ZL

Devbhoomi Pulp and Paper Industries Pvt Ltd.
Khata No 404, Khasra No 742 ,Village - Ibraheempur, Jwalapur, Dist- Haridwar(U.K.)

Anjani is sales manager`;

test("the full legal block beside the GST number wins over the short Party line", () => {
  const r = legalFromMessage(MSG, "Dev Bhoomi paper Pvt Ltd.")!;
  assert.equal(r.name, "Devbhoomi Pulp and Paper Industries Pvt Ltd.");
  assert.equal(r.gst, "05AAECD9981C1ZL");
  assert.equal(r.state, "Uttarakhand");
  assert.match(r.address, /^Khata No 404, Khasra No 742, Village - Ibraheempur/);
});
test("nothing is taken without a GST number, for another company, or for our own GST", () => {
  assert.equal(legalFromMessage(MSG.replace(/GST No.*\n/, ""), "Dev Bhoomi paper Pvt Ltd."), null);
  assert.equal(legalFromMessage(MSG, "Western Kraft Paper"), null);
  assert.equal(legalFromMessage("Ashoka Rolls LLP\nGST 09ABNFA7944B1ZA", "Ashoka Rolls"), null);
});
