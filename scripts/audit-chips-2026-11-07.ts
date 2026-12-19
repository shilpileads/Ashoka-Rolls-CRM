// READ-ONLY chips audit of the INBOX: runs every inbox mail's chips through contradiction rules and writes data/chips-audit-2026-11-07.csv (every inbox mail with its chips) + prints the rule hits.
// Stop the app first (the database allows one process). Nothing is changed in Gmail or the app.
// @ts-nocheck
import fs from "fs";
import { auditPlans } from "../src/lib/mailLabels";
import { modifyToken } from "../src/lib/gmail";

(async () => {
  const token = await modifyToken();
  const h = { authorization: `Bearer ${token}` };
  const inbox = new Set(); let page = "";
  do {
    const r = await (await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/threads?labelIds=INBOX&maxResults=500${page ? "&pageToken=" + page : ""}`, { headers: h })).json();
    for (const t of r.threads ?? []) inbox.add(t.id); page = r.nextPageToken ?? "";
  } while (page);
  const all = await auditPlans();
  const plans = process.argv.includes("--all") ? all : all.filter((p) => inbox.has(p.hex));
  const planned = new Set(all.map((p) => p.hex));
  const missing = [...inbox].filter((t) => !planned.has(t));
  console.log("threads in the inbox:", inbox.size, "| with chips planned:", plans.length, "| in the inbox but unknown to the app:", missing.length);
  for (const t of missing.slice(0, 8)) { const d = await (await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/threads/${t}?format=metadata&metadataHeaders=Subject&metadataHeaders=From`, { headers: h })).json(); const hd = d.messages?.[0]?.payload?.headers ?? []; console.log("   unknown:", (hd.find((x) => x.name === "Subject")?.value ?? "").slice(0, 60), "|", (hd.find((x) => x.name === "From")?.value ?? "").slice(0, 40)); }
  const chip = (p, pre) => p.labels.find((l) => l.startsWith(pre)) ?? "";
  const hits = {}; const add = (rule, p) => { (hits[rule] ??= []).push(p); };
  for (const p of plans) {
    const i = p.info ?? {}; const L = p.labels; const full = L.some((l) => /^1 /.test(l)) && L.some((l) => /^3 /.test(l));
    const type = chip(p, "2 "), stage = L.find((l) => /^6\.\d/.test(l)) ?? "", sug = L.find((l) => /^00 /.test(l)) ?? "", work = chip(p, "4 "), mgr = chip(p, "5 "), via = chip(p, "6 ");
    const single = L.length === 1 && !/^0 /.test(L[0]);
    if (full && L.length < 7) add("A. relevant mail with fewer than 7 chips", p);
    if (full && !via) add("B. no 'came to' chip", p);
    if (full && !/^6 via /.test(via)) add("C. 'came to' not worded 'via ...'", p);
    if (full && /Not business/.test(stage)) add("D. all 7 chips but stage says Not business", p);
    if (i.cls?.includes("enquiry") && !i.hasEnq && full && !/New enquiry/.test(type) && i.lastdir !== "out") add("E. thread holds an enquiry, nothing recorded, but type is not 'New enquiry?'", p);
    if (/New enquiry/.test(type) && !/CREATE ENQUIRY/.test(sug)) add("F. type says New enquiry? but no CREATE ENQUIRY suggestion", p);
    if (/CREATE ENQUIRY/.test(sug) && i.hasEnq) add("G. suggests CREATE ENQUIRY although an enquiry is recorded", p);
    if (/SEND TO: PO/.test(sug) && !/^2 (PO|Follow-up on PO)$/.test(type)) add("H. suggests PO but type is not PO", p);
    if (/SEND TO: QUOTATION/.test(sug) && !/uotation/.test(type)) add("I. suggests QUOTATION but type is not a quotation", p);
    if (/SEND TO: PI/.test(sug) && !/(nvoice|PI)/.test(type)) add("J. suggests PI AND INVOICE but type is not PI/invoice", p);
    if (/Promotional|Other mail|Procurement mail/.test(L.join("|")) && single && ["po", "quotation", "revised_quotation", "pi", "invoice", "payment"].includes(i.lastcls ?? "")) add("K. one-chip (non-business) mail whose type is a business document", p);
    if (full && /Jobwork|New roll/.test(work) && !/\?/.test(work) && !i.hasEnq) add("L. real work type shown but no enquiry recorded", p);
    if (full && /6\.[1-9]/.test(stage) && !i.hasEnq && !/(Needs attention)/.test(stage)) add("M. journey stage 6.1-6.9 although no enquiry is recorded", p);
    if (full && /Unassigned/.test(mgr) && i.hasEnq) add("N. enquiry recorded but manager Unassigned", p);
    if (full && /Not a client/.test(L.join("|")) && /^1 /.test(L.find((l) => /^1 /.test(l)) ?? "") && /(Quotation sent|PO received|PI sent|Invoiced)/.test(stage)) add("O. 'Not a client' but a business stage", p);
    if (!full && !single && !L.includes("0 Accounts/Bills")) add("P. unexpected chip set", p);
    p._row = [p.hex, (i.subj ?? "").replace(/[\r\n",]+/g, " ").slice(0, 90), (i.from ?? "").replace(/,/g, " "), L.filter((l) => !/^0 /.test(l) || /^00 /.test(l)).join(" | ")];
  }
  fs.writeFileSync("C:/AshokaRolls/data/chips-audit-2026-11-07.csv", "thread,subject,from,chips\n" + plans.map((p) => p._row.map((c) => `"${c}"`).join(",")).join("\n"));
  const kinds = { relevant_7_chips: plans.filter((p) => p.labels.some((l) => /^3 /.test(l))).length, one_chip: plans.filter((p) => p.labels.length === 1 && !/^0 /.test(p.labels[0])).length, accounts_bills: plans.filter((p) => p.labels.includes("0 Accounts/Bills")).length };
  console.log("INBOX mails checked:", plans.length, kinds);
  for (const [rule, ps] of Object.entries(hits).sort()) {
    console.log(`\n${rule}: ${ps.length}`);
    for (const p of ps.slice(0, 5)) console.log("   -", (p.info?.subj ?? "").slice(0, 60), "=>", p.labels.filter((l) => !/^6 via|^5 /.test(l)).join(" | ").slice(0, 150));
  }
  console.log("\nrules with no hits are clean.");
  process.exit(0);
})();
