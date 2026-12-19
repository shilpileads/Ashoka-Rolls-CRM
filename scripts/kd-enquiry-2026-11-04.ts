// Records the Kailashidevi Pulps & Paper enquiry (spare backing roll + spare applicator roll for the blade coater). Source and sales manager are left empty on purpose (not told).
// Undo: data/kd-enquiry-undo-2026-11-04.json (delete that enquiry id and its rolls/activity).
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";
(async () => {
  const db = await getDb(); const q = async (s, p = []) => (await db.query(s, p)).rows;
  const CLIENT = 113;
  const msg = "Spare Backing roll suitable for your blade coater, without bearing and bearing housing\nFinished Diameter: 600 mm\nFace length: 3950 mm\nBearing centre: As per previous supply\nRubber thickness: 22.5 mm (Nitrile rubber)\nQty: 1 No.\n\nSpare Applicator roll suitable for your blade coater, without bearing and bearing housing\nFinished Diameter: 320 mm\nFace length: 3950 mm\nBearing centre: As per previous supply\nRubber thickness: 12.5 mm (Nitrile rubber)\nQty: 1 no.";
  await db.query("BEGIN");
  try {
    const c = (await q("SELECT COALESCE(max(substring(ref from '[0-9]+$')::int),0)::int n FROM enquiries WHERE ref LIKE 'NR-26-27/%'"))[0].n;
    const c2 = (await q("SELECT COALESCE(max(substring(enquiry_no from '[0-9]+$')::int),0)::int n FROM enquiries WHERE enquiry_no LIKE 'AR/ENQ/2026-27/%'"))[0].n;
    const ref = `NR-26-27/${String(c + 1).padStart(4, "0")}`, no = `AR/ENQ/2026-27/${String(c2 + 1).padStart(4, "0")}`;
    const e = (await q(`INSERT INTO enquiries (enquiry_no, ref, client_id, enquiry_date, received_at, enquiry_type, subject, client_message, stage, status)
      VALUES ($1,$2,$3,'2026-11-04','2026-11-04','new_roll','Spare Backing roll and Spare Applicator roll for blade coater',$4,'enquiry','open') RETURNING id`, [no, ref, CLIENT, msg]))[0].id;
    const mk = async (n, type, dia, fl, spec) => await db.query(`INSERT INTO enquiry_rolls (enquiry_id, line_no, roll_type, qty, dia, fl, our_coating, other_spec) VALUES ($1,$2,$3,1,$4,$5,'Nitrile rubber',$6)`, [e, n, type, dia, fl, spec]);
    await mk(1, "Spare Backing Roll (blade coater)", 600, 3950, "Without bearing and bearing housing. Bearing centre as per previous supply. Rubber thickness 22.5 mm (Nitrile).");
    await mk(2, "Spare Applicator Roll (blade coater)", 320, 3950, "Without bearing and bearing housing. Bearing centre as per previous supply. Rubber thickness 12.5 mm (Nitrile).");
    await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Enquiry recorded',$2)", [e, "Spare backing roll Dia 600 x 3950 and spare applicator roll Dia 320 x 3950 for the blade coater (photo of the client's technical offer request)"]);
    await db.query("COMMIT");
    fs.writeFileSync("../data/kd-enquiry-undo-2026-11-04.json", JSON.stringify({ enquiry: e }));
    console.log("created enquiry", e, ref, no);
  } catch (err) { await db.query("ROLLBACK"); console.log("FAILED", String(err.message)); }
  process.exit(0);
})();
