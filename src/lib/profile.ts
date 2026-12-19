import fs from "node:fs";
import path from "node:path";

let cache: { mtime: number; text: string } | null = null;

/** What Ashoka makes and doesn't (docs/CAPABILITIES.md). Read fresh whenever the file is edited. */
export function companyProfile(): string {
  const file = path.resolve(process.cwd(), "..", "docs", "CAPABILITIES.md");
  try {
    const m = fs.statSync(file).mtimeMs;
    if (!cache || cache.mtime !== m) cache = { mtime: m, text: fs.readFileSync(file, "utf8") };
    return cache.text;
  } catch {
    return "(no company profile file found)";
  }
}
