// Enquiries made on the basis of a quotation ("no enquiry received") have no roll lines. Read what the client asked for (rollers, sizes, coating, type of work) from the quotation itself:
// its saved lines if it has them, else the PDF that was sent. Never invents: unknown = empty.
// Usage: npx tsx scripts/noenq-rolls-fill.ts --limit 3         (shows what it reads, writes nothing)
//        npx tsx scripts/noenq-rolls-fill.ts --apply           (writes; undo file data/noenq-rolls-undo-2026-11-04.json)
// @ts-nocheck
import { getDb } from "../src/lib/db";
import fs from "node:fs";
import path from "node:path";
const env = fs.readFileSync(path.resolve(process.cwd(), ".env.local"), "utf8");
const KEY = (env.match(/^ANTHROPIC_API_KEY=(.*)$/m) || [])[1]?.trim().replace(/^["']|["']$/g, "");
const MODEL = (env.match(/^ANTHROPIC_MODEL=(.*)$/m) || [])[1]?.trim() || "claude-sonnet-5-5";
const PROMPT = `This is a quotation Ashoka Rolls LLP sent to a client (industrial rollers for paper mills). Write the ENQUIRY it answers: what the client required. Return ONLY one JSON object, no other text:
{"type":"new_roll" or "jobwork","work":"" ,"rolls":[{"roll_type":"name of the roller","qty":1,"dia":null,"fl":null,"coating":null}]}
Rules: never invent, use null / "" when the quotation does not say. "new_roll" when we are to MAKE a new roller; "jobwork" when the client's own roller is re-coated, ground or repaired. For jobwork, "work" lists what is done, e.g. "Recoating", "Grinding", "Repair", "Recoating + Grinding". dia and fl are millimetres (a size "Dia 600 x 3180" is dia 600, fl 3180). Do not include prices.`;
(async () => {
  const apply = process.argv.includes("--apply");
  const li = process.argv.indexOf("--limit"), limit = li > 0 ? parseInt(process.argv[li + 1], 10) : 9999;
  if (!KEY) { console.log("no API key"); process.exit(1); }
  const db = await getDb();
  const q = async (s: string, p: unknown[] = []) => (await db.query<any>(s, p)).rows;
  const todo = await q(`SELECT e.id, e.enquiry_type t, left(c.name,34) cname FROM enquiries e JOIN clients c ON c.id=e.client_id
    WHERE e.duplicate_of IS NULL AND e.no_enquiry_on_file AND EXISTS (SELECT 1 FROM quotes q WHERE q.enquiry_id=e.id AND NOT q.is_test)
      AND NOT EXISTS (SELECT 1 FROM enquiry_rolls r WHERE r.enquiry_id=e.id) ORDER BY e.id LIMIT ${limit}`);
  console.log(todo.length, "enquiries to read");
  const undo: any = { rolls: [], types: [] };
  let done = 0, skipped = 0;
  const one = async (e: any) => {
    const lines = await q(`SELECT l.description FROM quote_lines l JOIN quotes x ON x.id=l.quote_id WHERE x.enquiry_id=$1 AND NOT x.is_test AND length(l.description)>15 ORDER BY x.revision, l.line_no LIMIT 12`, [e.id]);
    const pdf = (await q(`SELECT pdf_url FROM quotes WHERE enquiry_id=$1 AND NOT is_test AND pdf_url IS NOT NULL ORDER BY revision, id LIMIT 1`, [e.id]))[0]?.pdf_url;
    const content: any[] = [];
    if (lines.length) content.push({ type: "text", text: "QUOTATION LINES:\n" + lines.map((l: any, i: number) => `${i + 1}. ${l.description}`).join("\n\n") });
    else if (pdf && fs.existsSync(pdf) && fs.statSync(pdf).size < 15e6 && /\.pdf$/i.test(pdf)) content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: fs.readFileSync(pdf).toString("base64") } });
    else { skipped++; return; }
    content.push({ type: "text", text: PROMPT });
    const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST", headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" }, body: JSON.stringify({ model: MODEL, max_tokens: 1500, messages: [{ role: "user", content }] }), signal: AbortSignal.timeout(110000) });
    if (!r.ok) { skipped++; return; }
    const j = await r.json(); const t = (j.content ?? []).map((c: any) => c.text ?? "").join(""); const a = t.indexOf("{"), b = t.lastIndexOf("}");
    if (a < 0) { skipped++; return; }
    let o: any; try { o = JSON.parse(t.slice(a, b + 1)); } catch { skipped++; return; }
    const rolls = (Array.isArray(o.rolls) ? o.rolls : []).filter((x: any) => x && String(x.roll_type || "").trim()).slice(0, 12);
    if (!rolls.length) { skipped++; return; }
    if (!apply) { console.log(`${e.cname}: ${o.type} ${o.work || ""} | ` + rolls.map((x: any) => `${x.qty ?? 1} x ${x.roll_type} ${x.dia ?? ""}x${x.fl ?? ""} ${x.coating ?? ""}`).join("; ")); done++; return; }
    let n = 0;
    for (const x of rolls) {
      const id = (await q(`INSERT INTO enquiry_rolls (enquiry_id, line_no, roll_type, qty, dia, fl, our_coating) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [e.id, ++n, String(x.roll_type).slice(0, 120), Math.max(1, Math.round(Number(x.qty) || 1)), Number(x.dia) || null, Number(x.fl) || null, x.coating ? String(x.coating).slice(0, 60) : null]))[0].id;
      undo.rolls.push(id);
    }
    const type = o.type === "new_roll" ? "new_roll" : "jobwork";
    undo.types.push({ id: e.id, t: e.t });
    await db.query("UPDATE enquiries SET enquiry_type=$2, jobwork_types=COALESCE(NULLIF(jobwork_types,''), $3) WHERE id=$1", [e.id, type, type === "jobwork" ? (String(o.work || "").trim() || null) : null]);
    await db.query("INSERT INTO activity (enquiry_id, action, detail) VALUES ($1,'Enquiry written from the quotation',$2)", [e.id, `no enquiry was received: what the client required (${rolls.length} roller line(s), ${type === "new_roll" ? "new roller" : "job work"}) read from the quotation sent`]);
    done++;
  };
  const queue = [...todo];
  await Promise.all(Array.from({ length: 3 }, async () => { while (queue.length) { const e = queue.shift(); try { await one(e); } catch (err) { skipped++; } } }));
  if (apply) fs.writeFileSync("../data/noenq-rolls-undo-2026-11-04.json", JSON.stringify(undo));
  console.log(`${apply ? "written" : "read"}: ${done} | skipped (no text or PDF, or not readable): ${skipped}`);
  process.exit(0);
})();
