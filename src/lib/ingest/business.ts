// "Business only" reading of an old mailbox: keep requests for quotation, enquiries, quotations sent, POs, proformas, invoices and payments;
// leave out marketplaces, tenders, shops, banks, travel and newsletters. The cheap header checks run BEFORE a mail is fully parsed.

const DENY_DOMAIN = /(tradeindia|tender247|tenderinfo|tendertiger|flipkart|amazon|indiamart|justdial|maxlife|axisbank|hdfcbank|icicibank|sbi\.co|airindia|airtel|zeiss|octovoy|websmileindia|jkmail|linkedin|facebook|google|microsoft|naukri|olx|paytm|policybazaar|thomascook|goindigo|makemytrip|ihcl|swiggy|zomato|youtube|instagram|twitter|quora|mailchimp|sendgrid|brevo|constantcontact|campaign|newsletter|noreply|no-reply|donotreply|mailer-daemon|alerts?@|news@)/i;
const DENY_SUBJECT = /(webinar|newsletter|unsubscribe|exhibition|\bexpo\b|summit|conference|booth|visitor badge|invitation|% off|discount|cibil|\bkyc\b|\botp\b|statement of|insurance|premium due|\bloan\b|\bemi\b|recharge|boarding pass|hotel|booking confirm|credit card|security alert)/i;
const BIZ_SUBJECT = /(enquir|inquir|\binq\b|rfq|request for|quot|offer|price|rates?\b|\bpo\b|p\.o\.|purchase order|order|proforma|pro-forma|\bpi\b|invoice|drawing|\bdrg\b|roll|roller|recoat|re-coat|coating|grinding|repair|journal|revis|regret|delivery|dispatch|challan|payment|advance|\btax\b)/i;

export const BIZ_KINDS = new Set(["enquiry", "quotation", "revised_quotation", "po", "pi", "invoice", "payment", "regret", "revision_request"]);
export const REVIEW_KINDS = ["enquiry", "quotation", "revised_quotation", "po", "pi"];

const decodeWords = (s: string) =>
  s.replace(/=\?([\w-]+)\?([BbQq])\?([^?]*)\?=/g, (_m, cs: string, enc: string, txt: string) => {
    try {
      const b = enc.toUpperCase() === "B" ? Buffer.from(txt, "base64") : Buffer.from(txt.replace(/_/g, " ").replace(/=([0-9A-F]{2})/gi, (_x, h: string) => String.fromCharCode(parseInt(h, 16))), "latin1");
      return new TextDecoder(/utf/i.test(cs) ? "utf-8" : "windows-1252").decode(b);
    } catch { return txt; }
  });

/** From and Subject, read from the first part of the raw mail without parsing it. */
export function quickHeader(raw: Buffer): { from: string; subject: string } {
  const head = raw.subarray(0, 12288).toString("latin1");
  const block = head.split(/\r?\n\r?\n/)[0];
  const get = (name: string) => {
    const m = new RegExp("^" + name + ":[ \\t]*((?:.*)(?:\\r?\\n[ \\t].*)*)", "im").exec(block);
    return m ? decodeWords(m[1].replace(/\r?\n[ \t]+/g, " ")).trim() : "";
  };
  return { from: get("From"), subject: get("Subject") };
}

export const emailOf = (from: string) => (/[\w.+'-]+@[\w.-]+/.exec(from)?.[0] ?? "").toLowerCase();
export const junkSender = (addr: string) => DENY_DOMAIN.test(addr);
export const junkSubject = (s: string) => DENY_SUBJECT.test(s);
export const businessSubject = (s: string) => BIZ_SUBJECT.test(s);
