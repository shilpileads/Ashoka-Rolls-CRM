/** The NEW part of a mail: everything above the quoted older conversation ("From: ... Sent: ...", "On ... wrote:", "-----Original Message-----").
 *  A reply that sits in a long thread must be read on its own, never together with the history below it. */
export function stripQuoted(text: string | null | undefined): string {
  const t = (text ?? "").replace(/\r/g, "");
  const re = /\n[ \t]*(?:From:[ \t]|-{2,}\s*Original Message|_{5,}|On\s.{5,200}?wrote:|Sent from my )/i;
  const m = re.exec(t);
  const cut = m && m.index > 30 ? t.slice(0, m.index) : t;
  return cut.trim();
}
