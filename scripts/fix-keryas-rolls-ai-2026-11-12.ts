// Puts the AI's correct read of Keryas Paper's new mail into enquiry 10957 (replacing its two plain-text rolls, which had no coating). Undo: data/undo-keryas-rolls-ai-2026-11-12.json. Stop the app first.
// @ts-nocheck
import fs from "fs";
for (const l of fs.readFileSync("C:/AshokaRolls/app/.env.local", "utf8").split(String.fromCharCode(10))) { const m = l.trim().match(/^([A-Z0-9_]+)=(.*)$/); if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^"|"$/g, ""); }
import { getDb } from "../src/lib/db";
(async () => {
  const db = await getDb();
  const mid = "mid:004701dd7279$4dbeebb0$e93cc310$@keryaspaper.com";
  const m = (await db.query("SELECT enquiry_id, thread_hex FROM emails WHERE gmail_msg_id=$1", [mid])).rows[0];
  const e = m.enquiry_id;
  const { readEnquiryWithAI, aiToForm } = await import("../src/lib/aiEnquiryRead");
  const ai = await readEnquiryWithAI(m.thread_hex, mid);
  if (!ai?.rolls?.length) { console.log("the AI returned no rolls: nothing changed"); process.exit(1); }
  const old = (await db.query("SELECT * FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no", [e])).rows;
  fs.writeFileSync("C:/AshokaRolls/data/undo-keryas-rolls-ai-2026-11-12.json", JSON.stringify({ enquiry: e, rolls: old }));
  await db.query("DELETE FROM enquiry_rolls WHERE enquiry_id=$1", [e]);
  const fd = new FormData(); aiToForm(fd, ai);
  const { insertRollsFromForm } = await import("../src/lib/rollRead");
  const n = await insertRollsFromForm(e, fd, "jobwork", ai.kind ?? "Recoating");
  await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Rolls read from the mail',$2)", [e, `${n} roll line(s): ${ai.rolls.map((r) => `${r.roll_type} ${r.coating ?? ""}`.trim()).join("; ")}`]);
  console.log("rolls:", JSON.stringify((await db.query("SELECT line_no, roll_type, qty, coating, dia, fl, other_spec FROM enquiry_rolls WHERE enquiry_id=$1 ORDER BY line_no", [e])).rows));
  process.exit(0);
})();
