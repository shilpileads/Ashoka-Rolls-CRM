import { one, query, run } from "@/lib/db";
import { clearCache } from "@/lib/cache";
import { fileBlock, type Block } from "@/lib/chat/ask";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-5-5";
interface C { name?: string | null; designation?: string | null; phone?: string | null; phone2?: string | null; email?: string | null; email2?: string | null }
interface Read { contacts: C[]; company_emails?: string[]; company_phones?: string[]; address: string | null; city: string | null; state: string | null; gst_no: string | null }
const clean = (v: unknown) => (typeof v === "string" && v.trim() && !/^(null|n\/a|na|none|-)$/i.test(v.trim()) ? v.trim() : null);

/**
 * POST { clientId, files:[{name,path}] }  -> reads a visiting card / letterhead / signature / PO / photo and returns the people and address it finds (nothing is saved).
 * POST { clientId, save: { contacts, address, city, state, gst_no } } -> saves what the person ticked, on that company only.
 */
export async function POST(req: Request) {
  try {
    const b = (await req.json()) as { clientId?: number; files?: { name: string; path: string }[]; save?: Partial<Read> };
    const cid = Number(b.clientId);
    const client = await one<{ id: number; name: string }>("SELECT id, name FROM clients WHERE id=$1", [cid]);
    if (!client) return Response.json({ error: "Company not found." }, { status: 404 });

    if (b.save) {
      let added = 0, updated = 0;
      for (const c of b.save.contacts ?? []) {
        const name = clean(c.name), email = clean(c.email)?.toLowerCase() ?? null, phone = clean(c.phone), email2 = clean(c.email2)?.toLowerCase() ?? null, phone2 = clean(c.phone2);
        if (!name && !email && !phone) continue;
        const dup = await one<{ id: number }>("SELECT id FROM contacts WHERE client_id=$1 AND (($2::text IS NOT NULL AND (lower(email)=$2::text OR lower(email2)=$2::text)) OR ($3::text IS NOT NULL AND lower(name)=lower($3::text) AND email IS NULL)) LIMIT 1", [cid, email, name]);
        if (dup) { await run("UPDATE contacts SET designation=COALESCE(designation,$2), phone=COALESCE(phone,$3), email=COALESCE(email,$4), email2=COALESCE(email2,$5), phone2=COALESCE(phone2,$6) WHERE id=$1", [dup.id, clean(c.designation), phone, email, email2, phone2]); updated++; continue; }
        const first = !(await one("SELECT 1 FROM contacts WHERE client_id=$1", [cid]));
        await run("INSERT INTO contacts (client_id, name, designation, phone, email, phone2, email2, is_primary) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [cid, name, clean(c.designation), phone, email, phone2, email2, first]);
        added++;
      }
      if (clean(b.save.address) || clean(b.save.city) || clean(b.save.state) || clean(b.save.gst_no))
        await run("UPDATE clients SET address=COALESCE($2,address), city=COALESCE($3,city), state=COALESCE($4,state), gst_no=COALESCE($5,gst_no) WHERE id=$1", [cid, clean(b.save.address), clean(b.save.city), clean(b.save.state), clean(b.save.gst_no)]);
      clearCache();
      return Response.json({ ok: true, added, updated });
    }

    const key = process.env.ANTHROPIC_API_KEY?.trim();
    if (!key) return Response.json({ error: "The AI key is not set (ANTHROPIC_API_KEY in .env.local)." }, { status: 400 });
    const blocks = (b.files ?? []).slice(0, 4).map(fileBlock).filter((x): x is Block => !!x);
    if (!blocks.length) return Response.json({ error: "Attach a photo (jpg, png) or a PDF." }, { status: 400 });
    const prompt = `This is for the company "${client.name}". Read the attached photo(s) or document(s): visiting cards, letterheads, email signatures, purchase orders or any paper. List every PERSON with a name, job title, mobile/phone and email, and the company's address, city, state and GST number if shown. Use only what is printed: never guess or invent a value, use null when missing. Ignore people and addresses that belong to Ashoka Rolls LLP (our own company). A visiting card or letterhead usually prints the COMPANY's email addresses and phone numbers beside the person: list them too, never leave them out. Read printed text carefully, also when the photo is rotated or slightly blurred. Reply with ONLY JSON: {"contacts":[{"name":"","designation":"","phone":"","email":""}],"company_emails":[""],"company_phones":[""],"address":"","city":"","state":"","gst_no":""}`;
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST", headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 2000, messages: [{ role: "user", content: [...blocks, { type: "text", text: prompt }] }] }),
    });
    if (!res.ok) return Response.json({ error: `AI service error ${res.status}` }, { status: 502 });
    const data = (await res.json()) as { content: { type: string; text?: string }[] };
    const text = data.content.filter((c) => c.type === "text").map((c) => c.text).join("");
    const m = text.match(/\{[\s\S]*\}/);
    let parsed: Partial<Read> = {};
    try { parsed = m ? JSON.parse(m[0]) : {}; } catch { /* unreadable */ }
    const have = await query<{ n: number }>("SELECT count(*)::int AS n FROM contacts WHERE client_id=$1", [cid]);
    const people = (parsed.contacts ?? []).map((c) => ({ name: clean(c.name), designation: clean(c.designation), phone: clean(c.phone), phone2: null as string | null, email: clean(c.email)?.toLowerCase() ?? null, email2: null as string | null, extra: false }))
      .filter((c) => (c.name || c.email || c.phone) && !/@ashokarolls\.com$/i.test(c.email ?? ""));
    const mails = [...new Set((parsed.company_emails ?? []).map((e) => clean(e)?.toLowerCase()).filter((e): e is string => !!e && e.includes("@") && !/@ashokarolls\.com$/i.test(e)))].filter((e) => !people.some((p) => p.email === e));
    const phones = (parsed.company_phones ?? []).map((x) => clean(x)).filter((x): x is string => !!x);
    // the card is that person's: they get the first company email (and phone) when they have none; every other email comes as its own, unticked, contact
    // one person on the card gets the first two company emails and the first two phones (email 1, email 2, phone 1, phone 2); anything beyond that comes as an unticked extra
    if (people.length === 1) {
      const p0 = people[0];
      if (!p0.email && mails.length) p0.email = mails.shift()!;
      if (!p0.email2 && mails.length) p0.email2 = mails.shift()!;
      const ph = phones.filter((x) => x !== p0.phone);
      if (!p0.phone && ph.length) p0.phone = ph.shift()!;
      if (!p0.phone2 && ph.length) p0.phone2 = ph.shift()!;
    }
    for (const e of mails) people.push({ name: null, designation: "company email", phone: null, phone2: null, email: e, email2: null, extra: true });
    return Response.json({
      contacts: people,
      address: clean(parsed.address), city: clean(parsed.city), state: clean(parsed.state), gst_no: clean(parsed.gst_no), existing: have[0]?.n ?? 0,
    });
  } catch (e) {
    return Response.json({ error: String((e as Error).message ?? e) }, { status: 500 });
  }
}
