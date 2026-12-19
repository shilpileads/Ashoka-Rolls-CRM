// Folds the old Gmail labels into 8 topic labels WITHOUT deleting anything:
//   every mail that carries an old label also gets the target label (labels are only ADDED), then the old label is hidden from the sidebar and from the mail row.
//   Old labels are NOT deleted: Gmail filters may still use them (this app cannot see filters), and a deleted label silently breaks those filters.
//   Before an old label is hidden, the target is checked to hold every one of its mails.
// Usage: npx tsx scripts/gmail-merge-labels.ts          (shows what it would do)
//        npx tsx scripts/gmail-merge-labels.ts --apply   (does it)
// @ts-nocheck
import { modifyToken } from "../src/lib/gmail";
const MAP: Record<string, string> = {
  "Enquiry/RFQ/RFO/Sinha Ji/NR Agarwal": "Enquiry/RFQ/RFO", "Enquiry/RFQ/RFO/Manoj Ji/Parason": "Enquiry/RFQ/RFO", "Enquiry/RFQ/RFO/Manoj Ji": "Enquiry/RFQ/RFO", "Enquiry/RFQ/RFO/Sinha Ji": "Enquiry/RFQ/RFO",
  "Sales Invoices": "Accounts/Bills", "Purchase Bills/Invoices": "Accounts/Bills", "Ledgers": "Accounts/Bills", "Debit Notes from customers": "Accounts/Bills", "Axis Bank": "Accounts/Bills",
  "Payment Reminders": "Payments", "Payment Received": "Payments", "Credflow": "Payments",
  "Machinery Promos": "Others", "Exhibitions": "Others", "Shilpi Old Outreach": "Others", "Google workspace": "Others",
  "Recruitment": "Hiring",
  "Procurement/Extruder": "Procurement", "Chemicals Buying": "Procurement",
};
const API = "https://gmail.googleapis.com/gmail/v1/users/me";
(async () => {
  const apply = process.argv.includes("--apply");
  const token = await modifyToken();
  const H = { authorization: "Bearer " + token, "content-type": "application/json" };
  const g = async (path: string, init?: any) => { const r = await fetch(API + path, { ...init, headers: { ...H, ...(init?.headers ?? {}) } }); if (!r.ok && r.status !== 204) throw new Error(`${path} -> ${r.status} ${(await r.text()).slice(0, 200)}`); return r.status === 204 ? {} : r.json(); };
  const labels = (await g("/labels")).labels as { id: string; name: string; type: string }[];
  const byName = new Map(labels.map((l) => [l.name, l.id]));
  const msgIds = async (labelId: string) => { const out: string[] = []; let pt = ""; do { const j = await g(`/messages?labelIds=${encodeURIComponent(labelId)}&maxResults=500${pt ? "&pageToken=" + pt : ""}`); out.push(...(j.messages ?? []).map((m: any) => m.id)); pt = j.nextPageToken ?? ""; } while (pt); return out; };
  const targets = [...new Set(Object.values(MAP))];
  for (const t of targets) if (!byName.has(t)) { if (apply) { const c = await g("/labels", { method: "POST", body: JSON.stringify({ name: t, labelListVisibility: "labelShow", messageListVisibility: "show" }) }); byName.set(t, c.id); } else console.log("would create label:", t); }
  const targetIds = new Map<string, Set<string>>(); // what each target holds (filled lazily)
  for (const [src, tgt] of Object.entries(MAP)) {
    const sid = byName.get(src);
    if (!sid) { console.log(`skip "${src}": no such label`); continue; }
    const ids = await msgIds(sid);
    console.log(`${src} -> ${tgt}: ${ids.length} messages`);
    if (!apply) continue;
    const tid = byName.get(tgt)!;
    for (let i = 0; i < ids.length; i += 1000) await g("/messages/batchModify", { method: "POST", body: JSON.stringify({ ids: ids.slice(i, i + 1000), addLabelIds: [tid] }) });
    if (!targetIds.has(tgt)) targetIds.set(tgt, new Set(await msgIds(tid)));
    const have = new Set(await msgIds(tid)); targetIds.set(tgt, have);
    const missing = ids.filter((x) => !have.has(x));
    if (missing.length) { console.log(`  !! ${missing.length} mails are not on "${tgt}" yet: "${src}" left as it is`); continue; }
    await g(`/labels/${sid}`, { method: "PATCH", body: JSON.stringify({ labelListVisibility: "labelHide", messageListVisibility: "hide" }) });
    console.log(`  ok: all ${ids.length} are on "${tgt}"; "${src}" is now hidden (not deleted)`);
  }
  console.log(apply ? "DONE" : "(nothing changed: run with --apply)");
  process.exit(0);
})().catch((e) => { console.error("FAILED:", e.message); process.exit(1); });
