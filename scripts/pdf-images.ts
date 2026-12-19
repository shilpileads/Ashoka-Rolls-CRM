// Pulls embedded JPEG scans out of a PDF so they can be looked at: npx tsx scripts/pdf-images.ts in.pdf outPrefix
import fs from "node:fs";
const [, , inp, outPrefix] = process.argv;
const buf = fs.readFileSync(inp);
let n = 0;
let pos = 0;
const SOI = Buffer.from([0xff, 0xd8, 0xff]);
const EOI = Buffer.from([0xff, 0xd9]);
while (true) {
  const s = buf.indexOf(SOI, pos);
  if (s < 0) break;
  let e = buf.indexOf(EOI, s + 3);
  // take the last EOI before the next "endstream"
  const endStream = buf.indexOf("endstream", s);
  while (e >= 0 && endStream > 0) {
    const nxt = buf.indexOf(EOI, e + 2);
    if (nxt < 0 || nxt > endStream) break;
    e = nxt;
  }
  if (e < 0) break;
  const out = `${outPrefix}-${++n}.jpg`;
  fs.writeFileSync(out, buf.subarray(s, e + 2));
  console.log(out, e - s, "bytes");
  pos = e + 2;
}
console.log("images:", n);
