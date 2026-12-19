// The left menu: the seven Ashoka action labels + the person's Exhibitions, Others and Procurement. Every other label of the person's own leaves the main list (still under "More"; nothing is deleted or renamed).
// Undo: data/left-menu-final-undo-2026-11-07.json (each label's earlier list setting).
// @ts-nocheck
import fs from "fs";
import { modifyToken } from "../src/lib/gmail";
(async () => {
  const token = await modifyToken();
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const A = "https://gmail.googleapis.com/gmail/v1/users/me/labels";
  const labels = (await (await fetch(A, { headers: h })).json()).labels;
  const app = (n) => /^(\d(\.\d+)? |Ashoka|Journey|Co\/|Type\/|Mgr\/|Via\/|Status\/)/.test(n);
  const keep = ["Exhibitions", "Others", "Procurement"];
  const undo = []; const hidden = [], shown = [];
  for (const l of labels.filter((x) => x.type === "user" && !app(x.name))) {
    const want = keep.includes(l.name) ? "labelShow" : "labelHide";
    if ((l.labelListVisibility ?? "labelShow") === want) continue;
    undo.push({ id: l.id, name: l.name, labelListVisibility: l.labelListVisibility ?? "labelShow" });
    const r = await fetch(`${A}/${l.id}`, { method: "PATCH", headers: h, body: JSON.stringify({ labelListVisibility: want }) });
    if (r.ok) (want === "labelShow" ? shown : hidden).push(l.name);
  }
  fs.writeFileSync("C:/AshokaRolls/data/left-menu-final-undo-2026-11-07.json", JSON.stringify(undo, null, 1));
  console.log("hidden from main list:", hidden.length, "| shown:", shown.join(", ") || "(already shown)");
  process.exit(0);
})();
