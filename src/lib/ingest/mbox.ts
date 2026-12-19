import fs from "node:fs";
import readline from "node:readline";

// Streams an mbox file (Google Takeout format) and yields each raw message as a Buffer.
// Messages start with a line beginning "From " that follows a blank line (or the file start).
export async function* readMbox(file: string, onBytes?: (n: number) => void): AsyncGenerator<Buffer> {
  const stream = fs.createReadStream(file, { encoding: "latin1", highWaterMark: 1 << 20 });
  const rl = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let cur: string[] = [];
  let prevBlank = true;
  let bytes = 0;
  for await (const line of rl) {
    bytes += line.length + 1;
    if (onBytes && bytes % 200000 < line.length + 2) onBytes(bytes);
    if (prevBlank && line.startsWith("From ") && /^From \S+.*\d{4}\s*$/.test(line)) {
      if (cur.length) yield Buffer.from(cur.join("\n"), "latin1");
      cur = [];
    } else {
      cur.push(line);
    }
    prevBlank = line.trim() === "";
  }
  if (cur.length) yield Buffer.from(cur.join("\n"), "latin1");
}
