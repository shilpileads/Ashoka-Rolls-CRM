// Builds / refreshes the contact book from the emails already stored. Run with the web app STOPPED:
//   npx tsx scripts/contacts.ts
import { buildContacts } from "../src/lib/ingest/contacts";

buildContacts((p) => console.log(`emails=${p.emails} added=${p.contactsAdded} updated=${p.contactsUpdated} gst=${p.gstSet}`))
  .then((p) => { console.log("DONE", JSON.stringify(p)); process.exit(0); })
  .catch((e) => { console.error(e); process.exit(1); });
