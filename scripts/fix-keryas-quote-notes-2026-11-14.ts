// Corrects the USD amount in the notes of the two Keryas quotations (the first version of the reader took "$1"). Stop the app first.
// @ts-nocheck
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  for (const [no, amt] of [["ARLLP/E/Q-079/26-27", "$8,325.00"], ["ARLLP/E/Q-081/26-27", "$3,095.00"]]) {
    await db.query("UPDATE quotes SET internal_notes=$2 WHERE lower(quote_no)=lower($1) AND enquiry_id=10957", [no, `Offer in US dollars: ${amt} (ex works). Recorded from the offer PDF in the mail thread.`]);
  }
  console.log(JSON.stringify((await db.query("SELECT quote_no, internal_notes FROM quotes WHERE enquiry_id=10957")).rows));
  console.log("documents of the enquiry:", JSON.stringify((await db.query("SELECT kind, name FROM documents WHERE enquiry_id=10957 AND name ~* '(black|ceramic)'")).rows));
  process.exit(0);
})();
