// Deletes the app's OLD / unused labels from marketing@'s Gmail. Deleting a Gmail label never deletes any mail: the mail stays, only the tag goes.
// Safety: a label is only deleted when NO mail thread carries it any more (0 threads). Labels still on mail are listed and left alone.
// The person's own labels, the current chips (1..6.x), and the Ashoka action labels are never touched.
// Run without --apply to see what it would do. Undo: data/delete-old-app-labels-undo-2026-11-07.json (name + colour of every deleted label, to re-create it).
// @ts-nocheck
import fs from "fs";
import { modifyToken } from "../src/lib/gmail";

const APP = /^(\d(\.\d+)? |Ashoka|Journey|Co\/|Type\/|Mgr\/|Via\/|Status\/)/;
const MAIL_TYPES = /^2 (We sent: |Follow-up|Enquiry mail$|New enquiry\?$|PO$|Payment$|Payment reminder$|Proforma invoice$|Invoice$|Quotation$|Revised quotation$|Regret$|Bill request$|Not read$|Promo$|Notice$|Shipping notice$|Bill instruction$|Internal mail$)/;
const OLD_FIVE = /^5 (Bill request|Enquiry mail|Follow-up|Invoice|New enquiry\?|Payment|PO|Proforma invoice|Quotation|Regret|Revised quotation|Payment reminder)$/;
const KEEP_ZERO = /^0 /;
const KEEP_ASHOKA = ["Ashoka/Create enquiry", "Ashoka/Quotation", "Ashoka/PO", "Ashoka/PI and invoice", "Ashoka/Payment", "Ashoka/Follow-up", "Ashoka/Not business", "Ashoka/Move out of inbox", "Ashoka/Could not create (open in app)", "Ashoka/Which enquiry? (not filed)"];

/** true = a label from an older version of the app's chips (or a leftover), safe to remove once no mail carries it */
const WITH_COMPANIES = process.argv.includes("--companies"); // also the "1 <company>" chips that are on no mail any more
function isOld(n: string): boolean {
  if (WITH_COMPANIES && /^1 /.test(n) && !/^1 (Existing client|Lead)$/.test(n)) return true; // (only ever deleted when on 0 threads, see below)
  if (KEEP_ZERO.test(n)) return false; // the action labels
  if (!APP.test(n)) return false;
  if (n.startsWith("Ashoka")) return !KEEP_ASHOKA.includes(n);
  if (/^(Journey|Co|Type|Mgr|Via|Status)\//.test(n)) return true;
  if (/^7 /.test(n)) return true; // the old "how it came" chip
  if (/^6 (direct|cc)$/.test(n)) return true; // the earlier "came to" wording
  if (/^6 (forwarded by|marketing@|.+ then copied to marketing@)/.test(n)) return true; // the longer "came to" chips
  if (/^(2 Promo \/ notice|1 Company not known|2 Mail type not read|3 Client or lead not known|4 Work type not set|2 Follow-up on proforma invoice|2 We sent: PO acknowledgement)$/.test(n)) return true; // the longer "not known" chips
  if (/^5\.\d/.test(n)) return true; // the old stage names
  if (/^1 (Existing client|Lead)$/.test(n)) return true; // old first chip
  if (/^2 /.test(n)) return !MAIL_TYPES.test(n); // old company chip
  if (/^3 /.test(n)) return !/^3 (Existing client|Lead|Not known)$/.test(n); // old manager chip
  if (/^5 /.test(n)) return OLD_FIVE.test(n); // old mail-type chip (managers are current)
  return false; // 1 <company>, 4 work, 5 manager, 6 came to, 6.x stage
}

(async () => {
  const apply = process.argv.includes("--apply");
  const token = await modifyToken();
  const h = { authorization: `Bearer ${token}`, "content-type": "application/json" };
  const A = "https://gmail.googleapis.com/gmail/v1/users/me/labels";
  const labels = (await (await fetch(A, { headers: h })).json()).labels.filter((l) => l.type === "user" && isOld(l.name));
  const still = [], gone = [], undo = [];
  for (let i = 0; i < labels.length; i += 10) {
    await Promise.all(labels.slice(i, i + 10).map(async (l) => {
      const d = await (await fetch(`${A}/${l.id}`, { headers: h })).json();
      if ((d.threadsTotal ?? 0) > 0) { still.push(`${l.name} (${d.threadsTotal} threads)`); return; }
      if (!apply) { gone.push(l.name); return; }
      const r = await fetch(`${A}/${l.id}`, { method: "DELETE", headers: h });
      if (r.ok) { gone.push(l.name); undo.push({ name: l.name, color: d.color ?? null, labelListVisibility: d.labelListVisibility, messageListVisibility: d.messageListVisibility }); }
    }));
  }
  if (apply) fs.writeFileSync("C:/AshokaRolls/data/delete-old-app-labels-undo-2026-11-07.json", JSON.stringify(undo, null, 1));
  console.log(apply ? "DELETED (empty, old):" : "WOULD DELETE (empty, old):", gone.length);
  console.log("LEFT ALONE, still on mail:", still.length); still.sort().forEach((x) => console.log("  ", x));
  process.exit(0);
})();
