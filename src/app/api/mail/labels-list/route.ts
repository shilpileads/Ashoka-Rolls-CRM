import { modifyToken } from "@/lib/gmail";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Read-only: every label in marketing@'s Gmail with its number of mail threads, split into the app's and the person's own. Changes nothing. */
export async function GET() {
  const token = await modifyToken();
  const h = { authorization: `Bearer ${token}` };
  const API = "https://gmail.googleapis.com/gmail/v1/users/me/labels";
  const list = ((await (await fetch(API, { headers: h })).json()) as { labels: { id: string; name: string; type: string }[] }).labels;
  const rows: { name: string; type: string; threads: number; mine: boolean }[] = [];
  for (let i = 0; i < list.length; i += 10) {
    await Promise.all(list.slice(i, i + 10).map(async (l) => {
      const d = (await (await fetch(`${API}/${l.id}`, { headers: h })).json()) as { threadsTotal?: number };
      const app = /^(\d(\.\d+)? |Ashoka|Journey|Co\/|Type\/|Mgr\/|Via\/|Status\/)/.test(l.name);
      rows.push({ name: l.name, type: l.type, threads: d.threadsTotal ?? 0, mine: l.type === "user" && !app });
    }));
  }
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return Response.json({ total: rows.length, rows });
}
