// Rule-based classification of one email (pure functions, no I/O).
export const OWN_DOMAINS = ["ashokarolls.com"];

export type Kind =
  | "enquiry" | "quotation" | "revised_quotation" | "po" | "pi" | "invoice" | "payment"
  | "regret" | "revision_request" | "followup" | "internal" | "vendor" | "other"
  | "invoice_issued" | "payment_reminder" | "report" | "bill_request";

export interface Msg {
  from: string; to: string[]; cc: string[]; subject: string; body: string;
  attachments: { filename: string; text: string }[];
  inReplyTo?: string | null;
}
export interface Classified {
  kind: Kind; direction: "in" | "out" | "internal"; confidence: number; reasons: string[];
  quoteRefs: string[]; poRefs: string[]; piRefs: string[]; invoiceRefs: string[];
}

const domainOf = (a: string) => (a.split("@")[1] ?? "").toLowerCase().replace(/[>\s]/g, "");
export const isOwn = (addr: string) => OWN_DOMAINS.includes(domainOf(addr));

export const FREE_MAIL = new Set(["gmail.com", "yahoo.com", "yahoo.co.in", "hotmail.com", "outlook.com", "rediffmail.com", "live.com", "icloud.com", "ymail.com", "aol.com", "protonmail.com"]);
export const domainKey = (addr: string) => {
  const d = domainOf(addr);
  return d && !FREE_MAIL.has(d) && !OWN_DOMAINS.includes(d) ? d : null;
};

const uniq = (a: string[]) => [...new Set(a)];

export function normQuoteRef(raw: string): string {
  return raw.toUpperCase().replace(/\s+/g, "").replace(/\/M-?(\d+)(?:-Q)?$/, (_m, d: string) => `/M${d.padStart(3, "0")}`);
}

export function extractRefs(text: string) {
  const quoteRefs = uniq(
    [...text.matchAll(/ARLLP\s?\/\s?[A-Z0-9&\-]+\s?\/\s?\d{4}\s?-\s?\d{2,4}\s?\/\s?M\s?-?\s?\d{1,4}/gi)].map((m) => normQuoteRef(m[0])),
  );
  const poRefs = uniq(
    [...text.matchAll(/(?:\bP\.?\s?O\.?|purchase\s+order|job\s+order|work\s+order)\s*(?:no\.?|number|#|:)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\/\-.]{3,24})/gi)].map((m) => m[1].toUpperCase()),
  );
  const piRefs = uniq(
    [...text.matchAll(/(?:pro\s?-?forma(?:\s+invoice)?|\bP\.?I\.?)\s*(?:no\.?|number|#)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\/\-.]{2,24})/gi)].map((m) => m[1].toUpperCase()),
  );
  const invoiceRefs = uniq(
    [...text.matchAll(/invoice\s*(?:no\.?|number|#)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\/\-.]{2,24})/gi)].map((m) => m[1].toUpperCase()),
  );
  return { quoteRefs, poRefs, piRefs, invoiceRefs };
}

const RX = {
  enquiry: /\b(enquir(?:y|ies)|inquir(?:y|ies)|inq\s*[#:.-]?\s*\d+|rfq|request\s+for\s+(?:a\s+)?(?:quotation|quote|offer)|please\s+(?:quote|send\s+(?:your\s+)?(?:best\s+)?(?:offer|quotation|price|rates?))|quote\s+(?:the\s+)?(?:price|rate)|requirement|looking\s+for|kindly\s+(?:quote|offer))\b/i,
  po: /\b(purchase\s+order|p\.?\s?o\.?\s*(?:no|number|#|attached|copy)|job\s+order|work\s+order|order\s+confirmation|please\s+proceed|released\s+(?:the\s+)?order|service\s+purchase\s+order)\b/i,
  pi: /\bpro\s?-?forma\b/i,
  invoice: /\b(tax\s+invoice|invoice\s*(?:no|number|#)|dispatch|delivery\s+challan|\bdc\s*no|gate\s+pass|e-?way\s*bill|lr\s*no)\b/i,
  payment: /\b(payment|remittance|utr|neft|rtgs|cheque|credit\s+advice|amount\s+(?:has\s+been\s+)?(?:credited|transferred)|outstanding|ledger)\b/i,
  regret: /\b(regret|not\s+interested|no\s+longer\s+(?:required|needed)|cancel(?:led|lation)?|not\s+required|drop(?:ped)?\s+the\s+(?:plan|requirement)|went\s+(?:with|to)\s+another|order\s+(?:placed|given)\s+(?:to|with)\s+(?:another|other))\b/i,
  vendor: /\b(unsubscribe|newsletter|webinar|exhibition|promotion|special\s+offer|digital\s+marketing|seo\s+services|bulk\s+email|lead\s+generation|we\s+are\s+(?:a\s+)?(?:leading\s+)?manufacturer)\b/i,
  quoteAtt: /(quot|offer|ARLLP)/i,
  revised: /\b(revis(?:ed|ion)|amended|updated\s+(?:offer|quotation))\b/i,
};

/** "no-regret rate" is a price request, not a regret. */
export const isRealRegret = (body: string) => RX.regret.test(body.replace(/\bno[-\s]?regrets?\b/gi, " "));
/** The client is asking for a better price / a revised offer on something we already quoted. */
const NEGOTIATE = /(higher\s+side|too\s+high|very\s+high|\breduce\b|lower\s+(?:the\s+|your\s+)?(?:price|rate)|\bdiscount|best\s+(?:rate|price)|final\s+(?:discounted\s+)?(?:rate|price|offer)|review\s+(?:the\s+|your\s+)?(?:quoted\s+)?(?:rate|price|offer|quot)|revise\s+(?:the\s+|your\s+)?(?:rate|price|offer|quot)|revised\s+(?:offer|quotation|quote|price)|price\s+reduction|negotiat)/i;
export const isRevisionRequest = (body: string) => NEGOTIATE.test(body);

export function classify(m: Msg): Classified {
  const reasons: string[] = [];
  const attNames = m.attachments.map((a) => a.filename).join(" ");
  const attText = m.attachments.map((a) => a.text.slice(0, 2500)).join("\n");
  const text = `${m.subject}\n${m.body.slice(0, 4000)}\n${attNames}\n${attText}`;
  const refs = extractRefs(text);

  const fromOwn = isOwn(m.from);
  const recipients = [...m.to, ...m.cc];

  // automated billing system (Credflow) and the internal billing-instruction mails are not client conversations
  const fromSystem = /(^|\.)credflow\.(co|in)$/i.test(domainOf(m.from));
  if (fromSystem) {
    const refsSys = extractRefs(`${m.subject}\n${attText}`);
    const base0 = { direction: "in" as const, ...refsSys };
    if (/^\s*payment reminder/i.test(m.subject)) { reasons.push("Credflow payment reminder"); return { kind: "payment_reminder", confidence: 0.95, reasons, ...base0 }; }
    if (/report/i.test(m.subject)) { reasons.push("Credflow report"); return { kind: "report", confidence: 0.95, reasons, ...base0 }; }
    if (/[A-Z]{1,3}\/\d{2}-\d{2}\/\d+/.test(m.subject) || /bearing invoice number/i.test(m.body)) { reasons.push("Credflow invoice"); return { kind: "invoice_issued", confidence: 0.95, reasons, ...base0 }; }
    reasons.push("Credflow notice"); return { kind: "report", confidence: 0.7, reasons, ...base0 };
  }
  if (/^\s*(revise\s+)?bill\s+for\b/i.test(m.subject)) {
    reasons.push("internal billing instruction (Bill For ... Send To Kheda)");
    return { kind: "bill_request", confidence: 0.9, reasons, direction: "internal", quoteRefs: [], poRefs: [], piRefs: [], invoiceRefs: [] };
  }
  const allOwn = fromOwn && recipients.length > 0 && recipients.every(isOwn);
  const direction: Classified["direction"] = allOwn ? "internal" : fromOwn ? "out" : "in";
  const base = { direction, ...refs } as const;
  const done = (kind: Kind, confidence: number): Classified => ({ kind, confidence, reasons, ...base });

  if (allOwn) { reasons.push("all participants are @ashokarolls.com"); return done("internal", 0.8); }

  const hasQuoteRef = refs.quoteRefs.length > 0;
  const attachedQuote = m.attachments.some((a) => RX.quoteAtt.test(a.filename));

  if (fromOwn && (hasQuoteRef || attachedQuote || /\bour\s+(?:best\s+)?(?:quotation|offer)\b|\bplease\s+find\s+attached\s+(?:our\s+)?(?:revised\s+)?(?:quotation|offer)\b/i.test(text))) {
    reasons.push(hasQuoteRef ? `quote ref ${refs.quoteRefs[0]}` : "quotation wording / attachment");
    return done(RX.revised.test(m.subject + " " + m.body.slice(0, 600)) ? "revised_quotation" : "quotation", hasQuoteRef ? 0.9 : 0.7);
  }
  if (RX.pi.test(text)) { reasons.push("proforma"); return done("pi", 0.8); }
  if (fromOwn && RX.invoice.test(text)) { reasons.push("invoice / dispatch wording"); return done("invoice", 0.75); }
  if (!fromOwn && RX.po.test(text) && (refs.poRefs.length > 0 || m.attachments.length > 0)) { reasons.push("purchase order wording"); return done("po", 0.8); }
  if (!fromOwn && isRevisionRequest(m.body.slice(0, 1500)) && !/\b(unsubscribe|webinar|exhibition)\b/i.test(text)) { reasons.push("asks for a better price / revised offer"); return done("revision_request", 0.7); }
  if (!fromOwn && isRealRegret(m.body.slice(0, 1500))) { reasons.push("regret / cancel wording"); return done("regret", 0.65); }
  if (RX.payment.test(text) && /\b(payment|remittance|utr|credit advice)\b/i.test(text)) { reasons.push("payment wording"); return done("payment", 0.6); }
  // a subject that itself says "Enquiry ..." / "RFQ ..." is a new request even when the mail carries a reply header
  const strongSubject = /\b(enquir(?:y|ies)|inquir(?:y|ies)|rfq|inq\s*[#:.-]?\s*\d+)\b/i.test(m.subject);
  const isReply = /^\s*(re|fwd?)\s*:/i.test(m.subject) || (!!m.inReplyTo && !strongSubject);
  if (!fromOwn && RX.enquiry.test(m.subject + "\n" + m.body.slice(0, 2500))) {
    reasons.push(isReply ? "enquiry wording (reply in thread)" : "enquiry wording (new thread)");
    return done(isReply ? "followup" : "enquiry", isReply ? 0.5 : 0.7);
  }
  if (RX.vendor.test(text)) { reasons.push("promotional wording"); return done("vendor", 0.6); }
  if (isReply) { reasons.push("reply in a thread"); return done("followup", 0.4); }
  return done("other", 0.3);
}
