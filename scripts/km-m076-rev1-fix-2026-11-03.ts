// KM Papers M076 R1: only the shell (pipe) thickness was asked for. Take back the pipe OD / ID I had also saved on the rolls and in the notes.
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";
(async () => {
  const db = await getDb();
  const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  const before = await q("SELECT id, shell_od, id_mm, shell_thk FROM enquiry_rolls WHERE enquiry_id=5644 ORDER BY line_no");
  const rev = (await q("SELECT id, revision_reason FROM quotes WHERE enquiry_id=5644 AND revision=1 AND own_pdf ORDER BY id DESC LIMIT 1"))[0];
  await db.query("UPDATE enquiry_rolls SET shell_od=NULL, id_mm=NULL WHERE enquiry_id=5644");
  if (rev) await db.query("UPDATE quotes SET revision_reason='Shell (pipe) thickness added for every roll. Prices and terms unchanged.' WHERE id=$1", [rev.id]);
  await db.query("UPDATE activity SET detail=$1 WHERE enquiry_id=5644 AND action='Revision 1 recorded (made outside the app)'", ["ARLLP/SSPMPL/2026-27/M076 R1 · shell (pipe) thickness added to all 4 rolls · prices unchanged · with P R Sinha"]);
  fs.writeFileSync("../data/km-m076-rev1-fix-undo-2026-11-03.json", JSON.stringify({ before, rev }));
  console.log("fixed", before.length, "rolls; revision", rev?.id);
  process.exit(0);
})();
