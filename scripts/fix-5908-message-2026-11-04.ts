// Keep the pasted message with enquiry 5908 (the longest saved copy of it), and drop the duplicate desk record made when it was reopened.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const docs = (await db.query<any>("SELECT id, updated, data->'state'->>'mail' AS m FROM desk_docs WHERE collection='quotes' AND data->'state'->'app'->>'enquiryId'='5908' ORDER BY length(coalesce(data->'state'->>'mail','')) DESC, updated ASC")).rows;
  console.log(docs.map((d) => d.id + ": " + String(d.m || "").length + " chars").join(" | "));
  const best = docs[0];
  if (!best?.m) { process.exit(0); }
  await db.query("UPDATE enquiries SET remarks=$1 WHERE id=5908", [best.m]);
  console.log("message kept:", best.m.replace(/\n/g, " / ").slice(0, 200));
  for (const d of docs.slice(1)) if (String(d.m || "").length < best.m.length) await db.query("DELETE FROM desk_docs WHERE collection='quotes' AND id=$1", [d.id]);
  process.exit(0);
})();
