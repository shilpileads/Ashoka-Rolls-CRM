// Gmail sorts the label list alphabetically, numbers first. The seven action labels are renamed to start with "0" so they sit at the very top of the left list.
// A rename keeps the same label (any mail carrying it keeps it). Undo: rename back to the "Ashoka/..." names listed below.
// @ts-nocheck
import { modifyToken } from "../src/lib/gmail";
(async () => {
  const token = await modifyToken();
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const A = "https://gmail.googleapis.com/gmail/v1/users/me/labels";
  const labels = (await (await fetch(A, { headers: h })).json()).labels;
  const map = {
    "Ashoka/Create enquiry": "0 Create enquiry", "Ashoka/Quotation": "0 Quotation", "Ashoka/PO": "0 PO", "Ashoka/PI and invoice": "0 PI and invoice",
    "Ashoka/Payment": "0 Payment", "Ashoka/Follow-up": "0 Follow-up", "Ashoka/Not business": "0 Not business",
  };
  for (const [from, to] of Object.entries(map)) {
    const l = labels.find((x) => x.name === from);
    if (!l) { console.log("not found:", from); continue; }
    const r = await fetch(`${A}/${l.id}`, { method: "PATCH", headers: h, body: JSON.stringify({ name: to }) });
    console.log(from, "->", to, r.status);
  }
  process.exit(0);
})();
