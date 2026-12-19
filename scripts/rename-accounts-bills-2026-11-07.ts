// Accounts/Bills -> "0 Accounts/Bills", shown in the left list (the person asked for it there). A rename keeps every mail on the label. Undo: rename it back to "Accounts/Bills".
// @ts-nocheck
import { modifyToken } from "../src/lib/gmail";
(async () => {
  const token = await modifyToken();
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const A = "https://gmail.googleapis.com/gmail/v1/users/me/labels";
  const l = (await (await fetch(A, { headers: h })).json()).labels.find((x) => x.name === "Accounts/Bills" && x.type === "user");
  if (!l) { console.log("not found"); process.exit(0); }
  const r = await fetch(`${A}/${l.id}`, { method: "PATCH", headers: h, body: JSON.stringify({ name: "0 Accounts/Bills", labelListVisibility: "labelShow" }) });
  console.log("Accounts/Bills -> 0 Accounts/Bills", r.status);
  process.exit(0);
})();
