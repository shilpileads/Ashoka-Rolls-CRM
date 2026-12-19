// "Ready" and a note on each roller that is inside: Mohit (or anyone with a login) marks a roller ready for dispatch and writes a remark; it shows on the Jobwork pages.
import { run } from "./db";

let ready: Promise<unknown> | null = null;
/** Adds the columns the first time they are needed (safe to call on every request). */
export function ensureRollerNotes(): Promise<unknown> {
  return (ready ??= (async () => {
    await run("ALTER TABLE jobcard_rollers ADD COLUMN IF NOT EXISTS ready boolean NOT NULL DEFAULT false");
    await run("ALTER TABLE jobcard_rollers ADD COLUMN IF NOT EXISTS ready_on date");
    await run("ALTER TABLE jobcard_rollers ADD COLUMN IF NOT EXISTS note text");
    await run("ALTER TABLE jobcard_rollers ADD COLUMN IF NOT EXISTS note_by text");
    await run("ALTER TABLE jobcard_rollers ADD COLUMN IF NOT EXISTS note_at timestamptz");
  })().catch((e) => { ready = null; throw e; }));
}
