// Test of the "Ashoka/Create enquiry" label on a promo thread (company unknown -> must fail safely, create nothing, and tell via the "Could not create" label).
// @ts-nocheck
import { modifyToken } from "../src/lib/gmail";
import { CREATE, CREATE_FAILED, STAGES } from "../src/lib/mailLabels";
const API = "https://gmail.googleapis.com/gmail/v1/users/me";
(async () => {
  const t = await modifyToken(); const H = { authorization: "Bearer " + t, "content-type": "application/json" };
  const g = async (p, init) => (await fetch(API + p, { ...init, headers: H })).json();
  const labels = (await g("/labels")).labels; const id = (n) => labels.find((l) => l.name === n)?.id;
  const nb = id(STAGES.other), cr = id(CREATE), fl = id(CREATE_FAILED);
  console.log("labels exist:", { notBusiness: !!nb, create: !!cr, failed: !!fl });
  const th = (await g(`/threads?labelIds=${nb}&maxResults=1`)).threads?.[0]?.id;
  console.log("test thread:", th);
  await g(`/threads/${th}/modify`, { method: "POST", body: JSON.stringify({ addLabelIds: [cr] }) });
  const r = await (await fetch("http://localhost:3100/api/mail/label", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ max: 1 }) })).json();
  console.log("run:", JSON.stringify({ created: r.created, failed: r.failed, error: r.error }));
  const after = await g(`/threads/${th}?format=minimal`); const names = (after.messages?.[0]?.labelIds ?? []).map((x) => labels.find((l) => l.id === x)?.name ?? x);
  console.log("labels on the thread now:", names.filter((n) => /Ashoka|^5\./.test(n)));
  if (fl) await g(`/threads/${th}/modify`, { method: "POST", body: JSON.stringify({ removeLabelIds: [fl] }) }); // tidy up the test
  process.exit(0);
})();
