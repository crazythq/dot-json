"use strict";
const fs = require("fs");
const path = require("path");

const text = fs.readFileSync(path.join(__dirname, "..", "plugin.json"), "utf8");
const query = "true";
const pattern = "\\b" + query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b";
const re = new RegExp(pattern, "gi");
const matches = [];
let m;
while ((m = re.exec(text)) !== null) {
  matches.push({ start: m.index, snippet: text.slice(m.index, m.index + 12) });
}

let failed = 0;
function ok(cond, name) {
  if (!cond) {
    failed += 1;
    console.error("FAIL", name);
    return;
  }
  console.log("ok  ", name);
}

ok(matches.length === 4, "four whole-word matches for true");
ok(matches[2].start === 3948, "third match offset (line ~168)");
ok(matches[3].start === 4412, "fourth match offset (line ~183)");
ok(matches[2].start < matches[3].start, "document order");

if (failed) process.exit(1);
console.log("\nall passed");