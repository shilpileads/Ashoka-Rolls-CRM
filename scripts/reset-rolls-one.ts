import { getDb } from "../src/lib/db";
(async () => { const db = await getDb(); const r = await db.query("DELETE FROM enquiry_rolls WHERE enquiry_id=$1 AND dia IS NULL AND fl IS NULL", [parseInt(process.argv[2], 10)]); console.log("removed empty lines:", r.affectedRows); process.exit(0); })();
