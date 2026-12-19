// Puts the person's OWN labels (everything that is not an app label) in Gmail's main left list, right after the action labels. Only the "show in list" setting changes; no mail and no label name is touched.
// Undo: data/show-own-labels-undo-2026-11-07.json (each label's earlier list setting).
// @ts-nocheck
import fs from "fs";
import { modifyToken } from "../src/lib/gmail";
(async () => {
  const token = await modifyToken();
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const A = "https://gmail.googleapis.com/gmail/v1/users/me/labels";
  const labels = (await (await fetch(A, { headers: h })).json()).labels;
  const app = (n) => /^(\d(\.\d+)? |Ashoka|Journey|Co\/|Type\/|Mgr\/|Via\/|Status\/)/.test(n);
  const undo = []; const shown = [];
  for (const l of labels.filter((x) => x.type === "user" && !app(x.name))) {
    undo.push({ id: l.id, name: l.name, labelListVisibility: l.labelListVisibility ?? "labelShow" });
    if (l.labelListVisibility === "labelShow") continue;
    const r = await fetch(`${A}/${l.id}`, { method: "PATCH", headers: h, body: JSON.stringify({ labelListVisibility: "labelShow" }) });
    if (r.ok) shown.push(l.name);
  }
  fs.writeFileSync("C:/AshokaRolls/data/show-own-labels-undo-2026-11-07.json", JSON.stringify(undo, null, 1));
  console.log("made visible:", shown.length, "->", shown.join(" | "));
  process.exit(0);
})();
