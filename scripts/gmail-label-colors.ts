// Sets the chip colours of the existing Journey/ and Type/ labels (one colour per stage). Colours only: no mail is touched.
// @ts-nocheck
import { modifyToken } from "../src/lib/gmail";
import { COLORS } from "../src/lib/mailLabels";
const API = "https://gmail.googleapis.com/gmail/v1/users/me";
(async () => {
  const token = await modifyToken();
  const H = { authorization: "Bearer " + token, "content-type": "application/json" };
  const labels = (await (await fetch(API + "/labels", { headers: H })).json()).labels as { id: string; name: string }[];
  let n = 0;
  for (const l of labels) {
    const c = COLORS[l.name]; if (!c) continue;
    const r = await fetch(`${API}/labels/${l.id}`, { method: "PATCH", headers: H, body: JSON.stringify({ color: { backgroundColor: c.bg, textColor: c.fg } }) });
    console.log(r.ok ? "coloured" : "FAILED " + r.status, l.name, c.bg); if (r.ok) n++;
  }
  console.log("done:", n);
  process.exit(0);
})();
