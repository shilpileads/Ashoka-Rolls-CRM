// The person's "Enquiry/RFQ/RFO" label and its four sub-labels get a "0 " in front, so they sit at the top of the left list. A rename keeps every mail. Undo: rename back (drop the "0 ").
// @ts-nocheck
import { modifyToken } from "../src/lib/gmail";
(async () => {
  const token = await modifyToken();
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const A = "https://gmail.googleapis.com/gmail/v1/users/me/labels";
  const labels = (await (await fetch(A, { headers: h })).json()).labels.filter((x) => x.type === "user" && (x.name === "Enquiry/RFQ/RFO" || x.name.startsWith("Enquiry/RFQ/RFO/")));
  for (const l of labels.sort((a, b) => b.name.length - a.name.length)) {
    const to = "0 " + l.name;
    const r = await fetch(`${A}/${l.id}`, { method: "PATCH", headers: h, body: JSON.stringify({ name: to, ...(l.name === "Enquiry/RFQ/RFO" ? { labelListVisibility: "labelShow" } : {}) }) });
    console.log(l.name, "->", to, r.status);
  }
  process.exit(0);
})();
