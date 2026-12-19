import { readToken } from "../src/lib/gmail";
(async () => {
  const t = await readToken("info");
  const r = await fetch("https://gmail.googleapis.com/gmail/v1/users/me/profile", { headers: { Authorization: `Bearer ${t}` } });
  console.log(r.status, await r.text());
  process.exit(0);
})();
