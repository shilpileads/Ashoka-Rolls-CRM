// Renames labels in Gmail WITHOUT touching any mail (a renamed label keeps all its mails):
//   journey stages "5.x ..." -> "6.x ..."   and   "how it came" labels "4 ..." -> "7 ...", so the new chip order is 1 type, 2 company, 3 manager, 4 work, 5 mail type, 6.x stage, 7 how it came.
// @ts-nocheck
import { modifyToken } from "../src/lib/gmail";
const API = "https://gmail.googleapis.com/gmail/v1/users/me";
const STAGE_OLD = ["5.1 Enquiry", "5.2 Quotation with manager", "5.3 Quotation sent", "5.4 Revised quotation", "5.5 PO received", "5.6 PI sent", "5.7 Advance paid", "5.8 Invoiced", "5.9 Paid", "5.91 Lost", "5.92 Needs attention", "5.93 Not business"];
(async () => {
  const t = await modifyToken(); const H = { authorization: "Bearer " + t, "content-type": "application/json" };
  const labels = (await (await fetch(API + "/labels", { headers: H })).json()).labels as { id: string; name: string; type: string }[];
  const have = new Set(labels.map((l) => l.name)); let n = 0;
  for (const l of labels) {
    if (l.type !== "user") continue;
    let to: string | null = null;
    if (STAGE_OLD.includes(l.name)) to = "6." + l.name.slice(2);
    else if (/^4 /.test(l.name)) to = "7 " + l.name.slice(2);
    if (!to || have.has(to)) { if (to) console.log("skip (target exists):", l.name); continue; }
    const r = await fetch(`${API}/labels/${l.id}`, { method: "PATCH", headers: H, body: JSON.stringify({ name: to }) });
    console.log(r.ok ? "renamed" : "FAILED " + r.status, JSON.stringify(l.name), "->", JSON.stringify(to)); if (r.ok) n++;
  }
  console.log("renamed", n, "labels");
  process.exit(0);
})();
