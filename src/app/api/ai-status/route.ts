import { NextResponse } from "next/server";
import { checkAiNow } from "@/lib/aiStatus";

export const dynamic = "force-dynamic";

/** "Check again" on the AI warning: asks the AI service now, then returns to the page. */
export async function GET(req: Request) {
  await checkAiNow();
  const host = req.headers.get("host") ?? "localhost:3100";
  let back = "/desk";
  try { const r = new URL(req.headers.get("referer") ?? ""); if (r.host === host) back = r.pathname + r.search; } catch { /* no page to go back to */ }
  return NextResponse.redirect(new URL(back, `http://${host}`), 303);
}
