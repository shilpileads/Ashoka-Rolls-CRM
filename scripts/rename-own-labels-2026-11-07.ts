// The person's own Exhibitions, Others and Procurement (and Procurement's sub-label) are renamed to start with "0 " so they sit at the top of the left list with the action labels.
// A rename keeps every mail on the label. Undo: rename back to the old names printed below.
// @ts-nocheck
import { modifyToken } from "../src/lib/gmail";
(async () => {
  const token = await modifyToken();
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const A = "https://gmail.googleapis.com/gmail/v1/users/me/labels";
  const labels = (await (await fetch(A, { headers: h })).json()).labels;
  const map = { "Procurement/Extruder": "0 Procurement/Extruder", "Procurement": "0 Procurement", "Others": "0 Others", "Exhibitions": "0 Exhibitions" };
  for (const [from, to] of Object.entries(map)) {
    const l = labels.find((x) => x.name === from && x.type === "user");
    if (!l) { console.log("not found:", from); continue; }
    const r = await fetch(`${A}/${l.id}`, { method: "PATCH", headers: h, body: JSON.stringify({ name: to, labelListVisibility: "labelShow" }) });
    console.log(from, "->", to, r.status);
  }
  process.exit(0);
})();
