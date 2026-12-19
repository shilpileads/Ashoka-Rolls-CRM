// The person's "0 Enquiry/RFQ/RFO" label had four sub-labels. Their mails are put on the main label, then the sub-labels are removed (a label removed never deletes mail).
// Undo: scripts/../data/enquiry-rfq-sublabels-undo-2026-11-07.json lists each sub-label and the threads that carried it.
// @ts-nocheck
import fs from "fs";
import { modifyToken } from "../src/lib/gmail";
(async () => {
  const token = await modifyToken();
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const A = "https://gmail.googleapis.com/gmail/v1/users/me";
  const labels = (await (await fetch(`${A}/labels`, { headers: h })).json()).labels.filter((x) => x.type === "user");
  const main = labels.find((l) => l.name === "0 Enquiry/RFQ/RFO");
  const subs = labels.filter((l) => l.name.startsWith("0 Enquiry/RFQ/RFO/"));
  const undo = [];
  for (const sl of subs) {
    const threads = [];
    let page = "";
    do {
      const r = await (await fetch(`${A}/threads?labelIds=${sl.id}&maxResults=500${page ? "&pageToken=" + page : ""}`, { headers: h })).json();
      threads.push(...(r.threads ?? []).map((t) => t.id)); page = r.nextPageToken ?? "";
    } while (page);
    undo.push({ name: sl.name, color: sl.color ?? null, threads });
    for (const t of threads) await fetch(`${A}/threads/${t}/modify`, { method: "POST", headers: h, body: JSON.stringify({ addLabelIds: [main.id] }) });
    console.log(sl.name, "->", threads.length, "thread(s) put on the main label");
  }
  fs.writeFileSync("C:/AshokaRolls/data/enquiry-rfq-sublabels-undo-2026-11-07.json", JSON.stringify(undo, null, 1));
  for (const sl of subs.sort((a, b) => b.name.length - a.name.length)) { const r = await fetch(`${A}/labels/${sl.id}`, { method: "DELETE", headers: h }); console.log("removed", sl.name, r.status); }
  process.exit(0);
})();
