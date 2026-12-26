import { NextResponse } from "next/server";
import { actingUser } from "@/lib/session";
import { findForCompany, numberInUse, readUploadedQuote, recordUploadedQuote, type SaveArgs } from "@/lib/uploadedQuote";
import { numberHint } from "@/lib/quoteNo";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Record a quotation made outside the app. multipart (file) = keep and read it; JSON {action:"find"} = enquiries of a company; JSON {action:"save"} = record it. */
export async function POST(req: Request) {
  const { me } = await actingUser();
  try {
    if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      const f = (await req.formData()).get("file");
      if (!(f instanceof File) || !f.size) return NextResponse.json({ error: "Choose the quotation file." }, { status: 400 });
      if (f.size > 30 * 1024 * 1024) return NextResponse.json({ error: "The file is over 30 MB." }, { status: 400 });
      const g = await readUploadedQuote(f.name, Buffer.from(await f.arrayBuffer()));
      return NextResponse.json({ ok: true, guess: g, enquiries: g.company ? await findForCompany(g.company) : [] });
    }
    const b = (await req.json().catch(() => ({}))) as { action?: string } & Partial<SaveArgs> & { company?: string };
    if (b.action === "find") return NextResponse.json({ ok: true, enquiries: await findForCompany(String(b.company ?? "")) });
    if (b.action === "check") { const eid = Number((b as { enquiryId?: unknown }).enquiryId) || null; return NextResponse.json({ ok: true, used: await numberInUse(String(b.quoteNo ?? "")), hint: await numberHint(String(b.quoteNo ?? ""), eid) }); }
    if (b.action === "save") {
      const r = await recordUploadedQuote({
        path: String(b.path ?? ""), name: String(b.name ?? "quotation.pdf"), company: String(b.company ?? ""), enquiryId: b.enquiryId ? Number(b.enquiryId) : null,
        quoteNo: String(b.quoteNo ?? ""), date: String(b.date ?? ""), total: b.total != null && Number.isFinite(Number(b.total)) ? Number(b.total) : null,
        work: b.work === "new_roll" ? "new_roll" : "job_work", managerId: b.managerId ? Number(b.managerId) : null, note: String(b.note ?? ""), userId: me?.id ?? null,
        enquiryDate: String(b.enquiryDate ?? ""), source: String(b.source ?? ""), message: String(b.message ?? ""), allowDuplicate: b.allowDuplicate === true, alreadySent: b.alreadySent === true, revisionReason: String(b.revisionReason ?? ""),
      });
      return NextResponse.json({ ok: true, ...r });
    }
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "failed" }, { status: 400 }); }
}
