import { listThreads } from "@/lib/chat/store";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ threads: await listThreads() });
}
