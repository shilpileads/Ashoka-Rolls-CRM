/** Senders that are never a customer: marketplace alerts, exhibition / magazine mailers, mass-mail platforms, SEO pitches.
 *  One pattern, used by the mail judge (never an enquiry) and by the "needs your decision" box (never listed). Works as a JS RegExp and as a Postgres `~*` pattern. */
export const BULK_SENDER_SRC = "(@machinio\\.com|machineseeker\\.com|@exapro\\.|alibaba\\.com|paperoneshow\\.net|exhibitions?[0-9]*@|radeecalexhicon|meprinter|panalinks|mailchimp|sendgrid|newsletter|no-?reply|noreply|@email\\.|@mail[0-9]+\\.|campaign|webinar)";
export const BULK_SENDER = new RegExp(BULK_SENDER_SRC, "i");
