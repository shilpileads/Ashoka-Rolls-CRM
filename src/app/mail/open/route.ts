import { NextResponse } from "next/server";
import { one } from "@/lib/db";
import { GMAIL, resolveGmailUrl } from "@/lib/mailLink";

export const dynamic = "force-dynamic";


/** "view mail" everywhere in the tracker: opens the real mail in Gmail (marketing@) when the mail is in that Gmail; otherwise the app's own copy of the mail. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const mid = url.searchParams.get("m") ?? "";
  const m = mid ? await one<{ gmail_msg_id: string; thread_hex: string | null; mailbox: string | null; message_id: string | null }>("SELECT gmail_msg_id, thread_hex, mailbox, message_id FROM emails WHERE gmail_msg_id=$1", [mid]) : undefined;
  const gmail = m ? await resolveGmailUrl(m) : /^[0-9a-f]{16}$/.test(mid) ? `${GMAIL}#all/${mid}` : null;
  return NextResponse.redirect(gmail ?? `${url.origin}/mail/view?m=${encodeURIComponent(mid)}`);
}
