// Hides (does NOT delete) the app's old labels from Gmail's left list, so only the useful ones show there: the 6.x journey stages and the three Ashoka/ action labels.
// Mail keeps every label; hiding only removes the entry from the sidebar. Undo: scripts/hide-old-app-labels-undo-2026-11-07.json lists what was changed (set labelListVisibility back to what it says).
// @ts-nocheck
import fs from "fs";
import { modifyToken } from "../src/lib/gmail";
(async () => {
  const token = await modifyToken();
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const A = "https://gmail.googleapis.com/gmail/v1/users/me/labels";
  const labels = (await (await fetch(A, { headers: h })).json()).labels;
  const keep = (n) => /^6\.\d+ /.test(n) || ["Ashoka/Create enquiry", "Ashoka/Move out of inbox", "Ashoka/Could not create (open in app)"].includes(n);
  const app = (n) => /^(\d(\.\d+)? |Ashoka|Journey|Co\/|Type\/|Mgr\/|Via\/|Status\/)/.test(n);
  const undo = []; let n = 0;
  for (const l of labels) {
    if (l.type !== "user" || !app(l.name) || keep(l.name)) continue;
    const d = await (await fetch(`${A}/${l.id}`, { headers: h })).json();
    if (d.labelListVisibility === "labelHide") continue;
    undo.push({ id: l.id, name: l.name, labelListVisibility: d.labelListVisibility ?? "labelShow" });
    const r = await fetch(`${A}/${l.id}`, { method: "PATCH", headers: h, body: JSON.stringify({ labelListVisibility: "labelHide" }) });
    if (r.ok) n++;
  }
  fs.writeFileSync("C:/AshokaRolls/data/hide-old-app-labels-undo-2026-11-07.json", JSON.stringify(undo, null, 1));
  console.log("hidden from the left list:", n, "| kept visible: journey stages + 3 action labels | your own labels untouched");
  process.exit(0);
})();
