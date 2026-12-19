import { actingUser } from "@/lib/session";
import { quoteAiConfigured } from "@/lib/quoteAI";
import { quoteFromFile } from "@/lib/quoteFromFile";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

/** POST multipart { file, quoteId?, enquiryId? }: a quotation written in Word/PDF is made again in our format. Answers { id, quoteNo, notes } or { error }. */
export async function POST(req: Request) {
  try {
    if (!quoteAiConfigured()) return Response.json({ error: "The AI key is not set (ANTHROPIC_API_KEY in .env.local)." }, { status: 400 });
    const f = await req.formData();
    const file = f.get("file");
    if (!(file instanceof File) || !file.size) return Response.json({ error: "Choose the Word or PDF file." }, { status: 400 });
    if (file.size > 15 * 1024 * 1024) return Response.json({ error: "The file is over 15 MB." }, { status: 400 });
    const num = (k: string) => { const v = parseInt(String(f.get(k) ?? ""), 10); return Number.isFinite(v) ? v : null; };
    const uid = (await actingUser()).me?.id ?? null;
    const r = await quoteFromFile({ name: file.name, buf: Buffer.from(await file.arrayBuffer()), quoteId: num("quoteId"), enquiryId: num("enquiryId"), userId: uid });
    return Response.json({ id: r.id, quoteNo: r.quoteNo, notes: [...r.notes, ...r.needs.map((n) => n.q)] });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "Something went wrong." }, { status: 500 });
  }
}
