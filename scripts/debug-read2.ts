import fs from "node:fs";
import path from "node:path";
process.env.ANTHROPIC_API_KEY = (fs.readFileSync(path.resolve(process.cwd(), ".env.local"), "utf8").match(/^ANTHROPIC_API_KEY=(.*)$/m)?.[1] ?? "").trim();
(async () => {
  const { readDrawing } = await import("../src/lib/drawingRead");
  try {
    const r = await readDrawing(process.argv[2]);
    console.log("rolls:", r.rolls.length, "usage:", JSON.stringify(r.usage));
    for (const x of r.rolls) console.log(JSON.stringify(x.values).slice(0, 400), "unsure:", x.unsure.join(","));
    console.log("notes:", r.notes);
  } catch (e) { console.log("ERROR:", String((e as Error).message)); }
})();
