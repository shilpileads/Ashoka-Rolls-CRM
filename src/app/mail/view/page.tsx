import Link from "@/components/NoPrefetchLink";
import { one, query } from "@/lib/db";
import { docHref } from "@/lib/files";
import { fmtDate } from "@/components/ui";
import { resolveGmailUrl } from "@/lib/mailLink";

export const dynamic = "force-dynamic";

/** One mail, as it was sent or received: read-only. Opened from the tracker's mail icons. */
export default async function MailView({ searchParams }: { searchParams: Promise<{ m?: string }> }) {
  const mid = (await searchParams).m;
  const m = mid ? await one<{ subject: string | null; from_addr: string | null; to_addr: string | null; cc_addr: string | null; sent_at: string | null; direction: string | null; body_text: string | null; body_html: string | null; mailbox: string | null; message_id: string | null; enquiry_id: number | null; thread_hex: string | null }>(
    "SELECT subject, from_addr, to_addr, cc_addr, sent_at::text AS sent_at, direction, body_text, body_html, enquiry_id, thread_hex, mailbox, message_id FROM emails WHERE gmail_msg_id=$1", [mid]) : undefined;
  if (!m) return <p className="text-sm text-stone-600">That mail is not in the app. <Link href="/" className="underline">Back to the tracker</Link></p>;
  const gmailHref = await resolveGmailUrl({ gmail_msg_id: mid!, thread_hex: m.thread_hex, mailbox: m.mailbox, message_id: m.message_id });
  const atts = await query<{ id: number; filename: string; saved_path: string | null }>("SELECT id, filename, saved_path FROM email_attachments WHERE email_key=$1 ORDER BY id", [mid]);
  return (
    <div className="max-w-3xl space-y-3">
      <div className="flex items-center gap-3 text-sm">
        {gmailHref ? <a href={gmailHref} target="_blank" rel="noreferrer" className="underline hover:text-red-700">Open in Gmail ↗</a> : <span className="text-stone-600">This mail is not in the marketing Gmail, so the app has the only copy</span>}
        {m.enquiry_id && <Link href={`/enquiries/${m.enquiry_id}`} className="underline hover:text-red-700">Open the enquiry</Link>}
        <Link href="/" className="underline hover:text-red-700">Back to the tracker</Link>
      </div>
      <div className="rounded-xl border border-stone-300 bg-white p-4">
        <h1 className="text-lg font-semibold">{m.subject ?? "(no subject)"}</h1>
        <div className="mt-1 text-[12px] text-stone-600">{m.sent_at ? fmtDate(m.sent_at) : ""} · {m.direction === "out" ? "sent by us" : m.direction === "internal" ? "internal" : "received"}</div>
        <div className="mt-1 text-[12px] text-stone-600">From {m.from_addr} · To {m.to_addr}{m.cc_addr ? ` · Cc ${m.cc_addr}` : ""}</div>
        <div className="mt-3">
          {m.body_html ? (
            <iframe title="mail" sandbox="" className="h-[28rem] w-full rounded-lg border border-stone-200 bg-white"
              srcDoc={`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"><base target="_blank"><style>body{font:13px Arial,sans-serif;color:#1c1917;margin:10px}</style>${m.body_html}`} />
          ) : (
            <pre className="whitespace-pre-wrap font-sans text-[13px] text-stone-800">{(m.body_text ?? "").trim() || "(no text)"}</pre>
          )}
        </div>
        <div className="mt-3 flex flex-wrap gap-2 text-sm">
          {atts.map((a) => { const h = docHref(a.saved_path); return h ? <a key={a.id} href={h} target="_blank" className="rounded-full border border-stone-300 px-2.5 py-1 text-red-700 hover:bg-red-50">📎 {a.filename}</a> : <span key={a.id} className="text-stone-400">📎 {a.filename}</span>; })}
        </div>
      </div>
    </div>
  );
}
