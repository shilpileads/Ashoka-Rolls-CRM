// Reads every waiting mail the way a person would and decides: is an outside party asking Ashoka for roll work?
// Uses Claude (small, cheap model) when ANTHROPIC_API_KEY is set; falls back to sensible rules when it is not or the call fails.
// Only mail still waiting (inbox_status new/triage) is ever moved; anything already created / deleted / handled is left alone.
import { query, run } from "./db";
import { BULK_SENDER } from "./bulkSender";

const KEY = () => process.env.ANTHROPIC_API_KEY?.trim();
const MODEL = () => process.env.ANTHROPIC_JUDGE_MODEL?.trim() || "claude-haiku-4-5-20251001";

let ready: Promise<void> | null = null;
/** Adds the two columns the first time (also done by the schema, this just makes a running server safe). */
export function ensureJudgeColumns(): Promise<void> {
  return (ready ??= (async () => {
    await run("ALTER TABLE emails ADD COLUMN IF NOT EXISTS ai_verdict text");
    await run("ALTER TABLE emails ADD COLUMN IF NOT EXISTS ai_why text");
    await run("ALTER TABLE emails ADD COLUMN IF NOT EXISTS ai_cat text");
  })().catch((e) => { ready = null; throw e; }));
}

const PROMPT = `Ashoka Rolls LLP (Ahmedabad / Delhi) makes, recoats, grinds, balances and repairs industrial rolls (rubber, polyurethane, ceramic, etc.) for paper mills, packaging, textile, steel and similar plants. Below are mails that reached its marketing mailbox and are not yet linked to any enquiry. For each one decide whether it is a GENUINE ENQUIRY.

GENUINE ENQUIRY (enquiry=true): an outside customer, or someone buying for a customer plant, asks Ashoka to supply a roll, quote, recoat, repair, grind, re-cover or balance rolls, or sends drawings / roll specifications / a roll list "for quotation" - even if the wording is short, has typos, is in another language, only says "quote" / "price" / "rates", comes from a big company, or the keywords "enquiry" / "RFQ" never appear. A clear follow-up that adds details to such a request also counts.

A QUOTATION OR TECHNO-COMMERCIAL OFFER sent TO Ashoka by a vendor (pumps, motors, machinery, raw material, any supplier; the subject may say QUOTATION or OFFER) is NOT an enquiry and the sender is NOT a customer: Ashoka is the one being quoted to (enquiry=false, customer=false).

ALSO A GENUINE ENQUIRY: a purchasing department asking for a quotation (an RFQ) for machine spare parts (rails, springs, levers, rollers, end rollers, spring rollers for printing or paper machines) - Ashoka also supplies machine spares, so it is an enquiry even when only some of the items are rolls. A mail that starts with "Re:" is still the enquiry itself when the thread has no enquiry yet and the mail carries the request (items, quantities, drawings); it is only a follow-up when the request was already answered or recorded.

NOT AN ENQUIRY (enquiry=false): introductions or sales pitches from someone selling to Ashoka (software, ERP, material handling, SEO, visas, marketing, staffing), newsletters, webinars, exhibitions and stall offers, awards, machinery / surplus / auction listings, social-media notifications, travel / shopping / bank / telecom promotions, GST / tax / courier / bank notices, job applications, vendor registrations, automated system mails, and requests for things Ashoka does not make.

CUSTOMER MAIL (customer=true): the sender is a customer or prospective customer of Ashoka (a plant that buys rolls or roll services) writing about THEIR OWN dealings with Ashoka. customer=false for suppliers and vendors selling to Ashoka, freight forwarders / logistics / shipping lines / couriers, banks and finance, consultants, marketplaces, government, and anyone Ashoka is paying or buying from.
For a customer mail give "topic": "po" (placing an order / purchase order / work order), "revision" (asks for a revised quotation, better price, negotiation, changes to the offer), "payment" (advance payment, payment advice, payment confirmation or follow-up on what they owe Ashoka), "dispatch" (delivery, dispatch, transport, receipt of rolls, gate pass, material status), "complaint" (quality problem, rejection, return, damage), or "other". For anything that is not a customer mail use "other".

A MAIL INSIDE A DEAL THAT IS ALREADY RUNNING, when the sender is a CUSTOMER, is NOT a new enquiry (enquiry=false, customer=true): a reply ("Re:", "AW:", "Fwd:") about an invoice, proforma invoice, closing invoice, payment, TT / bank advice, certificate of origin, dispatch, packing, shipping documents, order confirmation, complaint or follow-up on a quotation already sent. Only a request for roll work that is NEW (a new roll, new drawing, new job) is an enquiry.
SUPPLIERS ARE NEVER CUSTOMERS (customer=false, enquiry=false), even when the subject says invoice, shipment, dispatch, checklist, certificate or shipping documents: freight forwarders, shipping and clearing agents (for example Pam India), banks, couriers, and anyone Ashoka is BUYING from or paying (for example Polytec / polytec-industrial.com, from whom Ashoka buys the DG200 casting machine: their closing invoice and certificate of origin are a purchase, not a customer deal).
Reply with ONE JSON array and nothing else, one object per item: {"id":"<id exactly as given>","enquiry":true|false,"customer":true|false,"topic":"po|revision|payment|dispatch|complaint|other","why":"<=10 plain words, say what they want or what it is"}.`;

type Row = { thread_id?: string | null; client_id?: number | null; sent_at?: string | null; gmail_msg_id: string; from_addr: string | null; from_name: string | null; subject: string | null; body_text: string | null; atts: string | null };


const stripSubject = (x: string | null) => (x ?? "").replace(/^(\s*(re|fwd?|fw|aw|wg|antw)\s*:\s*)+/i, "").replace(/\s+/g, " ").trim().toLowerCase();

/** The enquiry a mail already belongs to: the same Gmail thread, else the same subject (without Re:/AW:) from the same company, within the last 6 months. null when it is a new matter. */
export async function existingEnquiryFor(r: { gmail_msg_id: string; thread_id?: string | null; client_id?: number | null; subject: string | null; sent_at?: string | null }): Promise<number | null> {
  if (r.thread_id) {
    const t = await query<{ enquiry_id: number }>("SELECT enquiry_id FROM emails WHERE thread_id=$1 AND enquiry_id IS NOT NULL AND gmail_msg_id<>$2 ORDER BY sent_at DESC LIMIT 1", [r.thread_id, r.gmail_msg_id]);
    if (t[0]) return t[0].enquiry_id;
  }
  const subj = stripSubject(r.subject);
  if (subj.length >= 12) {
    const t = await query<{ enquiry_id: number }>(
      `SELECT enquiry_id FROM emails WHERE enquiry_id IS NOT NULL AND gmail_msg_id<>$1 AND lower(regexp_replace(regexp_replace(COALESCE(subject,''), '^(\\s*(re|fwd?|fw|aw|wg|antw)\\s*:\\s*)+', '', 'i'), '\\s+', ' ', 'g')) = $2
         AND ($3::int IS NULL OR client_id=$3 OR client_id IS NULL) AND sent_at > now() - interval '180 days' ORDER BY sent_at DESC LIMIT 1`, [r.gmail_msg_id, subj, r.client_id ?? null]);
    if (t[0]) return t[0].enquiry_id;
  }
  return null;
}

/** Rule fallback, used only when Claude is unavailable. Deliberately generous toward real requests: a person confirms anyway. */
export function ruleJudge(r: { from_addr: string | null; subject: string | null; body_text: string | null; atts?: string | null }): { enquiry: boolean; why: string } {
  const subj = r.subject ?? "";
  const body = (r.body_text ?? "").slice(0, 1500);
  const all = `${subj}\n${body}\n${r.atts ?? ""}`;
  const pitch = /(unsubscribe|newsletter|webinar|exhibition|stall|auction|surplus|summit|awards?|visa|seo\b|digital marketing|we (?:are|offer|provide)|introduc|partner with us|limited[- ]time|% (?:off|discount)|offer ends|dussehra|diwali|happy (?:new year|diwali|dussehra))/i;
  const ask = /(quot(?:e|ation|ing|ating)|rfq|enquir|inquir|price|rates?\b|offer\b|supply of|kindly (?:send|quote)|please (?:send|quote|provide|revert)|drawings?)/i;
  const roll = /(\broll(?:s|er|ers)?\b|rubber|polyurethane|\bpu\b|ceramic|recoat|re-?cover|grinding|shaft|drum|nip|transfer roll|press roll|calender)/i;
  // our own group's affairs (the sister mill, its incentive filing, its consultants) and consultants in general are never a customer enquiry
  if (/(ashoka pulp|iiepp|ernst|\bey\.com|e&y\b|disbursement)/i.test(`${all} ${r.from_addr ?? ""}`)) return { enquiry: false, why: "our own group's affairs, not a customer" };
  if (/ashoka/i.test(subj) && ask.test(subj)) return { enquiry: true, why: "subject asks Ashoka for a quote" };
  if (roll.test(all) && ask.test(subj) && !pitch.test(subj)) return { enquiry: true, why: "asks for a quote on rolls" };
  return { enquiry: false, why: pitch.test(all) ? "promotion or sales pitch" : "no request for roll work" };
}

async function ask(items: unknown[]): Promise<{ id: string; enquiry: boolean; customer?: boolean; topic?: string; why?: string }[]> {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": KEY()!, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL(), thinking: { type: /haiku/i.test(String(MODEL())) ? "disabled" : "between_tools" }, max_tokens: 2500, messages: [{ role: "user", content: `${PROMPT}\n\nITEMS:\n${JSON.stringify(items)}` }] }),
    signal: AbortSignal.timeout(90_000),
  });
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 160)}`);
  const j = (await r.json()) as { content?: { type: string; text?: string }[] };
  const t = (j.content ?? []).map((c) => c.text ?? "").join("");
  return JSON.parse(t.slice(t.indexOf("["), t.lastIndexOf("]") + 1));
}

/** Judges a batch of mails with the same prompt (used by clean-up scripts). */
export async function judgeItems(items: { id: string; from: string; subject: string; attachments?: string; body: string }[]) { return ask(items); }

/**
 * Judges waiting mail. `force` re-judges everything waiting (the "Re-check with AI" button); otherwise only mail not judged yet.
 * Returns how many were judged and how many moved between "New enquiries" and "Other mail".
 */
export async function judgeWaiting(opts: { force?: boolean } = {}): Promise<{ judged: number; promoted: number; demoted: number; usedAi: boolean }> {
  await ensureJudgeColumns();
  const rows = await query<Row>(
    `SELECT m.gmail_msg_id, m.thread_id, m.client_id, m.sent_at::text AS sent_at, m.from_addr, m.from_name, m.subject, left(m.body_text, 1500) AS body_text,
            (SELECT string_agg(a.filename, ', ') FROM email_attachments a WHERE a.email_key=m.gmail_msg_id) AS atts
     FROM emails m
     WHERE m.inbox_status IN ('new','triage','reply') AND m.direction='in' ${opts.force ? "" : "AND (m.ai_verdict IS NULL OR m.ai_why LIKE 'Rule:%')"}
     ORDER BY m.sent_at DESC LIMIT 300`);
  if (!rows.length) return { judged: 0, promoted: 0, demoted: 0, usedAi: false };

  const verdicts = new Map<string, { enquiry: boolean; why: string; cat: string; customer: boolean }>();
  let usedAi = false;
  if (KEY()) {
    for (let i = 0; i < rows.length; i += 10) {
      const chunk = rows.slice(i, i + 10);
      try {
        const out = await ask(chunk.map((r) => ({ id: r.gmail_msg_id, from: `${r.from_name ?? ""} <${r.from_addr ?? ""}>`, subject: r.subject ?? "", attachments: r.atts ?? "", body: (r.body_text ?? "").replace(/\s+/g, " ").slice(0, 1100) })));
        for (const o of out) if (o && typeof o.id === "string" && typeof o.enquiry === "boolean") verdicts.set(o.id, { enquiry: o.enquiry, customer: o.enquiry || o.customer === true, why: String(o.why ?? "").slice(0, 120), cat: o.enquiry ? "enquiry" : o.customer && ["po", "revision", "payment", "dispatch", "complaint"].includes(String(o.topic)) ? String(o.topic) : "other" });
        usedAi = true;
      } catch {
        // one bad mail must not sink nine good ones: ask about each on its own before falling back to the rules
        for (const r of chunk) {
          try {
            const one = await ask([{ id: r.gmail_msg_id, from: `${r.from_name ?? ""} <${r.from_addr ?? ""}>`, subject: r.subject ?? "", attachments: r.atts ?? "", body: (r.body_text ?? "").replace(/\s+/g, " ").slice(0, 900) }]);
            for (const o of one) if (o && typeof o.id === "string" && typeof o.enquiry === "boolean") { verdicts.set(o.id, { enquiry: o.enquiry, customer: o.enquiry || o.customer === true, why: String(o.why ?? "").slice(0, 120), cat: o.enquiry ? "enquiry" : o.customer && ["po", "revision", "payment", "dispatch", "complaint"].includes(String(o.topic)) ? String(o.topic) : "other" }); usedAi = true; }
          } catch { /* the rules below decide this one */ }
        }
      }
    }
  }
  let promoted = 0, demoted = 0;
  for (const r of rows) {
    let v = verdicts.get(r.gmail_msg_id) ?? { ...ruleJudge(r), cat: ruleJudge(r).enquiry ? "enquiry" : "other", customer: true };
    let src = verdicts.has(r.gmail_msg_id) ? "AI" : "Rule";
    // the app is for enquiries and the mails about them only: marketplace alerts, exhibition and magazine mailers, mass-mail platforms are never one, whatever the AI says
    if (BULK_SENDER.test(r.from_addr ?? "")) { v = { enquiry: false, customer: false, why: "mass mail / promotion", cat: "other" }; src = "Rule"; }
    const cur = await query<{ inbox_status: string }>("SELECT inbox_status FROM emails WHERE gmail_msg_id=$1", [r.gmail_msg_id]);
    // a reply on an existing enquiry stays a reply only when it comes from the customer; a supplier, forwarder or promotion that landed on an enquiry is filtered out
    let status = cur[0]?.inbox_status === "reply" ? (v.customer ? "reply" : "triage") : v.enquiry ? "new" : "triage";
    // part of a deal we already have (same thread / same subject): it goes to that enquiry as a reply, never as a new enquiry
    if (v.customer && cur[0]?.inbox_status !== "reply") {
      const eid = await existingEnquiryFor(r).catch(() => null);
      if (eid) { await run("UPDATE emails SET enquiry_id=$2 WHERE gmail_msg_id=$1 AND enquiry_id IS NULL", [r.gmail_msg_id, eid]); status = "reply"; }
    }
    if (cur[0]?.inbox_status === "triage" && status === "new") promoted++;
    if (cur[0]?.inbox_status === "new" && status === "triage") demoted++;
    await run(
      `UPDATE emails SET ai_verdict=$2, ai_why=$3, inbox_status=$4, ai_cat=$5, classification=CASE WHEN $4='new' THEN 'enquiry' ELSE classification END
       WHERE gmail_msg_id=$1 AND inbox_status IN ('new','triage','reply')`,
      [r.gmail_msg_id, v.enquiry ? "enquiry" : "not", `${src}: ${v.why}`, status, v.cat]);
  }
  return { judged: rows.length, promoted, demoted, usedAi };
}
