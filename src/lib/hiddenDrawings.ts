// Files on an enquiry that are not drawings (a logo, our own quotation PDF) can be taken off the costing sheet's drawing list; the file itself is never deleted.
import { query, run } from "./db";

let ready: Promise<unknown> | null = null;
const ensure = () => (ready ??= run("CREATE TABLE IF NOT EXISTS hidden_drawings (enquiry_id integer NOT NULL, key text NOT NULL, PRIMARY KEY (enquiry_id, key))").catch((e) => { ready = null; throw e; }));

/** One spelling of a file's place, whether it comes from a file:/// link or a saved path. */
export const drawingKey = (p: string) => p.replace(/^file:\/+/i, "").split("\\").join("/").toLowerCase();

export async function hiddenDrawingKeys(enquiryId: number): Promise<Set<string>> {
  await ensure();
  return new Set((await query<{ key: string }>("SELECT key FROM hidden_drawings WHERE enquiry_id=$1", [enquiryId])).map((r) => r.key));
}
export async function hideDrawing(enquiryId: number, key: string) {
  await ensure();
  await run("INSERT INTO hidden_drawings (enquiry_id, key) VALUES ($1,$2) ON CONFLICT DO NOTHING", [enquiryId, key.toLowerCase()]);
}

/** Mail attachments that are never drawings: our own logo and signature pictures, our own quotations, social icons. */
export const NOT_A_DRAWING_FILE = "a.filename !~* '(logo|signature|ARLLP|banner|facebook|linkedin|twitter|instagram)' AND COALESCE(a.kind,'') <> 'quote'";
