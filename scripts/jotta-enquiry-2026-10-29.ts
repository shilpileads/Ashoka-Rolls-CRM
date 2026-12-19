// Records the Jotta Graphics deal that went straight to a proforma: contact, one enquiry (3 roller sets), the mails and their attachments.
// Writes an undo file with every id it creates.
import { getDb } from "../src/lib/db";
import fs from "node:fs";
(async () => {
  const db = await getDb();
  const CLIENT = 435, SUMIT = 35;
  const q = async (sql: string, p: unknown[] = []) => (await db.query<any>(sql, p)).rows;
  const mails = await q(`SELECT gmail_msg_id, subject, sent_at::text s, to_char(sent_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"') iso, thread_id, cc_addr FROM emails WHERE lower(from_addr)='jottafale@yahoo.com' AND direction='in' ORDER BY sent_at`);
  console.log("mails", mails.map((m: any) => `${m.s.slice(0, 16)} ${m.subject}`).join(" | "));
  const reqs = mails.filter((m: any) => !/^re:/i.test(m.subject ?? ""));
  const payment = mails.filter((m: any) => /^re:/i.test(m.subject ?? ""));
  if (reqs.length !== 3 || payment.length < 1) { console.log("UNEXPECTED mail set, stopping"); process.exit(1); }
  if ((await q("SELECT 1 FROM enquiries WHERE client_id=$1 AND enquiry_date >= '2026-10-01'", [CLIENT])).length) { console.log("JOTTA already has an October enquiry, stopping"); process.exit(1); }
  const undo: Record<string, unknown> = {};
  await db.query("BEGIN");
  try {
    // contacts: the sender, and the two people copied
    const people = [["Jotta Matafele", "jottafale@yahoo.com", "sender"], ["Bill Choi", "jotta9fale@gmail.com", "cc"], ["Jotta Crafts", "jottacrafts@gmail.com", "cc"]] as const;
    const pids: { id: number; role: string }[] = [];
    const newContacts: number[] = [];
    for (const [name, email, role] of people) {
      const ex = await q("SELECT id FROM contacts WHERE client_id=$1 AND lower(email)=$2 LIMIT 1", [CLIENT, email]);
      let id = ex[0]?.id;
      if (!id) { id = (await q("INSERT INTO contacts (client_id, name, email, is_primary) VALUES ($1,$2,$3,false) RETURNING id", [CLIENT, name, email]))[0].id; newContacts.push(id); }
      pids.push({ id, role });
    }
    undo.contacts = newContacts;
    // the enquiry
    const when = new Date(reqs[0].iso);
    const d = when.toISOString().slice(0, 10);
    const y = when.getFullYear(), st = when.getMonth() >= 3 ? y : y - 1;
    const lbl = `${String(st % 100).padStart(2, "0")}-${String((st + 1) % 100).padStart(2, "0")}`, long = `${st}-${String((st + 1) % 100).padStart(2, "0")}`;
    const c1 = (await q("SELECT COALESCE(max(substring(ref from '[0-9]+$')::int),0)::int n FROM enquiries WHERE ref LIKE $1", [`NR-${lbl}/%`]))[0].n;
    const c2 = (await q("SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int),0)::int n FROM enquiries WHERE enquiry_no LIKE $1", [`AR/ENQ/${long}/%`]))[0].n;
    const ref = `NR-${lbl}/${String(c1 + 1).padStart(4, "0")}`, no = `AR/ENQ/${long}/${String(c2 + 1).padStart(4, "0")}`;
    const subject = "Sakurai 466SIP, Sakurai Oliver66EZ and GTO52 rollers (Jotta Graphics)";
    const e = (await q(`INSERT INTO enquiries (enquiry_no, ref, client_id, contact_id, enquiry_date, received_at, source, enquiry_type, subject, sales_manager_id, stage, status)
        VALUES ($1,$2,$3,$4,$5::date,$6,'Email - marketing@','new_roll',$7,$8,'enquiry','open') RETURNING id`,
        [no, ref, CLIENT, pids[0].id, d, when.toISOString(), subject, SUMIT]))[0].id;
    undo.enquiry = e;
    for (const p of pids) await db.query("INSERT INTO enquiry_contacts (enquiry_id, contact_id, role) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [e, p.id, p.role]);
    const names = ["Sakurai 466SIP rollers (additional order)", "Sakurai Oliver66EZ ink rollers and continuous plate dampening", "GTO52 ink rollers with conventional dampening rollers"];
    const byRoll: Record<string, string> = { "466sip": names[0], "oliver66ez": names[1], "gto52": names[2] };
    reqs.forEach((m: any, i: number) => {});
    const lines = [...reqs].sort((a: any, b: any) => (a.s < b.s ? -1 : 1)).map((m: any) => {
      const t = (m.subject ?? "").toLowerCase().replace(/\s+/g, "");
      return t.includes("466sip") ? names[0] : t.includes("oliver66ez") || t.includes("66ez") ? names[1] : names[2];
    });
    for (let i = 0; i < lines.length; i++) await db.query("INSERT INTO enquiry_rolls (enquiry_id, line_no, roll_type, qty) VALUES ($1,$2,$3,1)", [e, i + 1, lines[i]]);
    void byRoll;
    // the mails, and the payment advice as a reply that still needs a person to look at it
    for (const m of reqs) await db.query("UPDATE emails SET enquiry_id=$2, client_id=$3, inbox_status='created' WHERE gmail_msg_id=$1", [m.gmail_msg_id, e, CLIENT]);
    for (const m of payment) await db.query("UPDATE emails SET enquiry_id=$2, client_id=$3, inbox_status='reply', classification='pi' WHERE gmail_msg_id=$1", [m.gmail_msg_id, e, CLIENT]);
    undo.mails = mails.map((m: any) => m.gmail_msg_id);
    await db.query(
      `INSERT INTO documents (enquiry_id, client_id, kind, name, url, gmail_msg_id)
       SELECT $1, $2, a.kind, a.filename, 'file:///' || replace(a.saved_path, '\', '/'), a.email_key
       FROM email_attachments a JOIN emails m ON m.gmail_msg_id=a.email_key
       WHERE m.enquiry_id=$1 AND a.saved_path IS NOT NULL AND (a.kind <> 'other' OR a.filename ~* '\.(pdf|dwg|dxf|docx?|xlsx?)$')
         AND NOT EXISTS (SELECT 1 FROM documents d WHERE d.gmail_msg_id=a.email_key AND d.name=a.filename)`, [e, CLIENT]);
    await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Enquiry recorded from mails',$2)", [e, "Proforma invoice ARLLP/PI/E-053/26-27 dated 28.10.2026 was sent by Sumit; the client confirmed the bank payment on 29.10.2026"]);
    await db.query("COMMIT");
    fs.writeFileSync("../data/jotta-enquiry-undo-2026-10-29.json", JSON.stringify(undo, null, 1));
    console.log("created enquiry", e, ref, no, "rolls", lines.length);
    console.log("docs", (await q("SELECT count(*)::int n FROM documents WHERE enquiry_id=$1", [e]))[0].n);
  } catch (err) { await db.query("ROLLBACK"); console.log("FAILED", String((err as Error).message)); }
  process.exit(0);
})();
