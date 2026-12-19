import { NextResponse } from "next/server";
import { actingUser } from "@/lib/session";
import { attachChallan, findDup, matchChallan, readChallan, recordChallan } from "@/lib/challan";
import type { ChallanLine, ChallanPerson, ChallanSave } from "@/lib/challanTypes";
import { challanForEnquiry } from "@/lib/linked";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const s = (v: unknown, n = 600) => String(v ?? "").slice(0, n);
const num = (v: unknown) => { if (v == null || v === "") return null; const x = parseFloat(String(v).replace(/,/g, "")); return Number.isFinite(x) ? x : null; };
const list = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
const noMatch = { lines: [], matches: [], suggest: { enquiryId: null, text: "The comparison could not be made. Search for the enquiry below, or make a new one." } };

function fields(b: Record<string, unknown>, userId: number | null): ChallanSave {
  const lines: ChallanLine[] = list(b.lines).map((l) => ({
    roller: s(l.roller, 90), work: s(l.work, 80), qty: num(l.qty) ?? 1, dia: num(l.dia), finishDia: num(l.finishDia), fl: num(l.fl), camber: s(l.camber, 40), hardness: s(l.hardness, 40), rubber: s(l.rubber, 80), jobNo: s(l.jobNo, 40), remark: s(l.remark, 200), thickness: s(l.thickness, 40), journalRepair: s(l.journalRepair, 80),
  }));
  const people: ChallanPerson[] = list(b.people).map((p) => ({ name: s(p.name, 90), designation: s(p.designation, 90), email: s(p.email, 120), phone: s(p.phone, 40), add: p.add === true, saved: null }));
  return {
    path: s(b.path, 800), name: s(b.name, 200), company: s(b.company, 160), address: s(b.address, 400), city: s(b.city, 60), state: s(b.state, 60), gstNo: s(b.gstNo, 20), challanNo: s(b.challanNo, 60), date: s(b.date, 10), receivedOn: s(b.receivedOn, 10),
    unit: b.unit === "Ahmedabad" ? "Ahmedabad" : "Ghaziabad", poRef: s(b.poRef, 60), remarks: s(b.remarks, 400), lines, people,
    jobCardNo: s(b.jobCardNo, 40), vehicleNo: s(b.vehicleNo, 60), transporter: s(b.transporter, 120), ewayNo: s(b.ewayNo, 40), returnBy: s(b.returnBy, 10), value: num(b.value), extra: list(b.extra).map((x) => ({ label: s(x.label, 60), value: s(x.value, 300) })).slice(0, 30),
    enquiryId: b.enquiryId ? Number(b.enquiryId) : null, managerId: b.managerId ? Number(b.managerId) : null, source: s(b.source, 60), userId, allowDuplicate: b.allowDuplicate === true,
  };
}

/** GET ?enquiry= : what the app knows for a challan of that enquiry, and its linked papers. */
export async function GET(req: Request) {
  const id = Number(new URL(req.url).searchParams.get("enquiry"));
  const d = Number.isInteger(id) && id > 0 ? await challanForEnquiry(id) : null;
  return d ? NextResponse.json(d) : NextResponse.json({ error: "not found" }, { status: 404 });
}

/** A client's challan. multipart (file) = keep, read and compare it; JSON action "match" = compare what is typed; "attach" = keep the copy on an entry already there; otherwise record it. */
export async function POST(req: Request) {
  const { me } = await actingUser();
  try {
    if ((req.headers.get("content-type") ?? "").includes("multipart/form-data")) {
      const fd = await req.formData(), f = fd.get("file");
      if (!(f instanceof File) || !f.size) return NextResponse.json({ error: "Choose the challan file." }, { status: 400 });
      if (f.size > 30 * 1024 * 1024) return NextResponse.json({ error: "The file is over 30 MB." }, { status: 400 });
      const guess = await readChallan(f.name, Buffer.from(await f.arrayBuffer()));
      const enquiry = Number(fd.get("enquiry")) || null;
      const match = await matchChallan(guess, enquiry).catch(() => noMatch);
      return NextResponse.json({ ok: true, guess, match });
    }
    const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const a = fields(b, me?.id ?? null);
    if (b.action === "match") {
      const match = await matchChallan(a, Number(b.include) || null).catch(() => noMatch);
      return NextResponse.json({ ok: true, match, dup: await findDup(a.company, a.challanNo) });
    }
    const r = b.action === "attach" ? await attachChallan(Number(b.jobcardId), a) : await recordChallan(a);
    return NextResponse.json({ ok: true, ...r });
  } catch (e) { return NextResponse.json({ error: e instanceof Error ? e.message : "failed", dup: (e as { dup?: unknown }).dup }, { status: 400 }); }
}
