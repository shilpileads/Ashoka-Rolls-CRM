// READ-ONLY: lists the labels that exist in marketing@'s Gmail, with how many messages carry each.
// @ts-nocheck
import { modifyToken } from "../src/lib/gmail";
(async () => {
  const t = await modifyToken();
  const api = "https://gmail.googleapis.com/gmail/v1/users/me";
  const L = (await (await fetch(api + "/labels", { headers: { authorization: "Bearer " + t } })).json()).labels ?? [];
  const user = L.filter((l) => l.type === "user");
  console.log("user labels:", user.length, "| system labels:", L.length - user.length);
  const rows = [];
  for (const l of user) {
    const d = await (await fetch(api + "/labels/" + l.id, { headers: { authorization: "Bearer " + t } })).json();
    rows.push({ name: l.name, id: l.id, msgs: d.messagesTotal ?? 0, threads: d.threadsTotal ?? 0, unread: d.messagesUnread ?? 0 });
  }
  rows.sort((a, b) => b.msgs - a.msgs);
  for (const r of rows) console.log(String(r.msgs).padStart(6), "msgs |", String(r.threads).padStart(5), "threads |", r.name);
  process.exit(0);
})();
