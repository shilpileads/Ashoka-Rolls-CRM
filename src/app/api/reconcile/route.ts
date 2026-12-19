import { reconcileAll } from "@/lib/reconcile";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** POST: bring every enquiry's status in line with its records (also runs after every mail check). */
export async function POST() {
  await reconcileAll();
  return Response.json({ ok: true });
}
