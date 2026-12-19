/** Which of our own mailboxes a mail was addressed to, in plain words: "Sumit (to) · also copied to marketing@". Our addresses only; the customer's are not shown. */
const OWN = /@(ashokarolls\.com|ashokaroll1|amdllp)/i;
const mail = (s: string) => (/[\w.+'-]+@[\w.-]+/.exec(s)?.[0] ?? "").toLowerCase();
const WHO: Record<string, string> = { sumit: "Sumit", manoj: "Manoj", mohit: "Mohit", shilpi: "Shilpi", info: "info@", marketing: "marketing@", sales: "sales@" };
const nice = (local: string) => WHO[local] ?? local + "@";

export function ourRecipients(to: string | null | undefined, cc: string | null | undefined): { to: string[]; cc: string[] } {
  const pick = (v: string | null | undefined) => [...new Set((v ?? "").split(/[;,]/).map(mail).filter((a) => a && OWN.test(a)).map((a) => a.split("@")[0]))];
  return { to: pick(to), cc: pick(cc) };
}

export function routeLabel(to: string | null | undefined, cc: string | null | undefined, stored: string | null | undefined, arrived?: string | null): string {
  // Gmail's own record of where it first landed beats the To line, which a customer may have left blank
  const r = ourRecipients(to, cc);
  // it landed in another mailbox first and was copied to marketing@: Gmail's own record says so
  if (arrived && stored && arrived !== stored) return `${nice(arrived)} · then copied to ${nice(stored)}`;
  // otherwise the company address written on the mail is the answer; Gmail's record only fills in when the To line holds none of ours
  if (!r.to.length && !r.cc.length && arrived) return nice(arrived);
  const named = [...r.to.map((x) => `${nice(x)} (to)`), ...r.cc.filter((x) => !r.to.includes(x)).map((x) => `${nice(x)} (cc)`)];
  const box = stored ? stored : "";
  const copied = box && !r.to.concat(r.cc).includes(box) ? ` · also copied to ${nice(box)}` : "";
  return `${named.join(" · ") || "no company address on the mail"}${copied}`;
}
