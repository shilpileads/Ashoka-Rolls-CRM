import fs from "node:fs";
import { extractText } from "../src/lib/ingest/extract";
(async () => {
  for (const p of process.argv.slice(2)) {
    const t = await extractText(p.split(/[\/]/).pop()!, "application/pdf", fs.readFileSync(p));
    console.log("=====", p.split(/[\/]/).pop());
    console.log(t.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").slice(0, 3500));
  }
  process.exit(0);
})();
