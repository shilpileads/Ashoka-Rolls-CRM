import { NextResponse } from "next/server";
import { actingUser } from "@/lib/session";
import { makePiFirstEnquiry, readUploadedPi, recordUploadedPi } from "@/lib/uploadedPi";
import { linkOptions, piLink } from "@/lib/piLink";
import { sameNumber } from "@/lib/piSame";
import type { PiFields } from "@/lib/piTypes";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const text = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const list = <T,>(v: unknown) => (Array.isArray(v) ? (v as T[]) : []);

/** Everything the screen sent, each field in its own type. */
function fields(b: Record<string, unknown>): PiFields {
  return {
    path: text(b.path), name: text(b.name) || "PI.pdf",
    piNo: text(b.piNo), date: text(b.date), reference: text(b.reference), poRef: text(b.poRef), poDate: text(b.poDate), work: b.work === "new_roll" ? "new_roll" : "job_work", kinds: text(b.kinds),
    unit: b.unit === "Ahmedabad" || b.unit === "Ghaziabad" ? b.unit : "",
    company: text(b.company), gstNo: text(b.gstNo), address: text(b.address), city: text(b.city), state: text(b.state), attn: text(b.attn),
    currency: text(b.currency) || "INR", basic: num(b.basic), taxType: b.taxType === "IGST" || b.taxType === "CGST+SGST" ? b.taxType : "", interstate: b.taxType === "IGST", gstPct: num(b.gstPct) ?? 18, gstAmount: num(b.gstAmount), otherCharges: num(b.otherCharges), grand: num(b.grand),
    advancePct: num(b.advancePct), advanceDue: num(b.advanceDue), received: num(b.received), receivedOn: text(b.receivedOn), mode: text(b.mode), paymentTerms: text(b.paymentTerms), deliveryTerms: text(b.deliveryTerms), remarks: text(b.remarks),
    bankName: text(b.bankName), bankAccount: text(b.bankAccount), bankIfsc: text(b.bankIfsc), bankBranch: text(b.bankBranch),
    extra: list<{ label: string; value: string }>(b.extra).map((x) => ({ label: text(x?.label), value: text(x?.value) })),
    lines: list<PiFields["lines"][number]>(b.lines).map((l) => ({ ...l, description: text(l?.description), roller: text(l?.roller), coating: text(l?.coating), qty: num(l?.qty) ?? 1, rate: num(l?.rate) ?? 0, amount: num(l?.amount) ?? 0, dia: num(l?.dia), fl: num(l?.fl) })),
    people: list<PiFields["people"][number]>(b.people).map((p) => ({ name: text(p?.name), designation: text(p?.designation), email: text(p?.email), phone: text(p?.phone), add: !!p?.add, saved: p?.saved ?? null })),
  };
}

/** GET ?enquiry= -> that enquiry's papers; ?number= -> who else has this PI number. */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const no = q.get("number");
  if (no !== null) return NextResponse.json({ sameNo: await sameNumber(no) });
  const id = parseInt(q.get("enquiry") ?? "", 10);
  return NextResponse.json({ link: Number.isFinite(id) ? await piLink(id) : null });
}

/** An uploaded PI. multipart (file) = keep and read it; JSON {action:"save"} = record it; JSON {action:"start"} = make the enquiry to make a PI on here. */
export async function POST(req: Request) {
  const { me } = await actingUser();
  try {
    if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      const f = (await req.formData()).get("file");
      if (!(f instanceof File) || !f.size) return NextResponse.json({ error: "Choose the PI file." }, { status: 400 });
      if (f.size > 30 * 1024 * 1024) return NextResponse.json({ error: "The file is over 30 MB." }, { status: 400 });
      const guess = await readUploadedPi(f.name, Buffer.from(await f.arrayBuffer()));
      const match = await linkOptions(guess).catch(() => ({ options: [], suggested: null }));
      return NextResponse.json({ ok: true, guess, match });
    }
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    if (b.action === "save") {
      const r = await recordUploadedPi({ ...fields(b), managerId: num(b.managerId), source: text(b.source), userId: me?.id ?? null, allowDuplicate: b.allowDuplicate === true, enquiryId: num(b.enquiryId), quoteId: num(b.quoteId), poId: num(b.poId) });
      return NextResponse.json({ ok: true, ...r });
    }
    if (b.action === "start") {
      const r = await makePiFirstEnquiry({
        company: text(b.company), work: b.work === "new_roll" ? "new_roll" : "job_work", kinds: text(b.kinds), managerId: num(b.managerId),
        source: text(b.source), date: new Date().toISOString().slice(0, 10), subject: text(b.subject).trim() || "Order agreed verbally: PI first", userId: me?.id ?? null,
      });
      return NextResponse.json({ ok: true, ...r });
    }
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "failed" }, { status: 400 }); }
}
