// READ-ONLY: how many mails/threads marketing@'s Gmail holds, against what the app has read.
// @ts-nocheck
import { modifyToken } from "../src/lib/gmail";
(async () => {
  const t = await modifyToken();
  const p = await (await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", { headers: { authorization: "Bearer " + t } })).json();
  console.log("Gmail marketing@:", JSON.stringify({ email: p.emailAddress, messages: p.messagesTotal, threads: p.threadsTotal }));
  process.exit(0);
})();
