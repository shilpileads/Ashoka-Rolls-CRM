import fs from "node:fs";
const src = process.argv[2], dst = process.argv[3];
if (!fs.existsSync(dst)) fs.linkSync(src, dst); // a second name for the same file: nothing is copied
console.log("ok", dst, (fs.statSync(dst).size / 1e9).toFixed(2), "GB");
