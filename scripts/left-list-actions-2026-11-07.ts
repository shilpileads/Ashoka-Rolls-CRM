// Gmail's left list: the app's journey-stage labels (6.x) and its two status labels leave the left list (they stay as chips on mails; nothing is deleted),
// and the seven action labels the person moves mails into are shown. Undo: data/left-list-undo-2026-11-07.json (what each label was before).
// @ts-nocheck
import fs from "fs";
import { modifyToken } from "../src/lib/gmail";
(async () => {
  const token = await modifyToken();
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const A = "https://gmail.googleapis.com/gmail/v1/users/me/labels";
  const labels = (await (await fetch(A, { headers: h })).json()).labels;
  const byName = new Map(labels.map((l) => [l.name, l]));
  const undo = [];
  const color = { backgroundColor: "#434343", textColor: "#ffffff" };
  const hide = [...byName.keys()].filter((n) => /^6\.\d+ /.test(n) || n === "Ashoka/Move out of inbox" || n === "Ashoka/Could not create (open in app)");
  for (const n of hide) {
    const l = byName.get(n); const d = await (await fetch(`${A}/${l.id}`, { headers: h })).json();
    undo.push({ id: l.id, name: n, labelListVisibility: d.labelListVisibility ?? "labelShow" });
    await fetch(`${A}/${l.id}`, { method: "PATCH", headers: h, body: JSON.stringify({ labelListVisibility: "labelHide" }) });
  }
  const show = ["Ashoka/Create enquiry", "Ashoka/Quotation", "Ashoka/PO", "Ashoka/PI and invoice", "Ashoka/Payment", "Ashoka/Follow-up", "Ashoka/Not business"];
  for (const n of show) {
    const l = byName.get(n);
    if (l) {
      const d = await (await fetch(`${A}/${l.id}`, { headers: h })).json();
      undo.push({ id: l.id, name: n, labelListVisibility: d.labelListVisibility ?? "labelShow", was: "existing" });
      await fetch(`${A}/${l.id}`, { method: "PATCH", headers: h, body: JSON.stringify({ labelListVisibility: "labelShow", messageListVisibility: "show", color }) });
    } else {
      const r = await fetch(A, { method: "POST", headers: h, body: JSON.stringify({ name: n, labelListVisibility: "labelShow", messageListVisibility: "show", color }) });
      const j = await r.json(); undo.push({ id: j.id, name: n, was: "created" });
      console.log("created", n, r.status);
    }
  }
  fs.writeFileSync("C:/AshokaRolls/data/left-list-undo-2026-11-07.json", JSON.stringify(undo, null, 1));
  console.log("hidden:", hide.length, "| shown:", show.join(", "));
  process.exit(0);
})();
