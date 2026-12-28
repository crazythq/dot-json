"use strict";
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const requiredImgs = [
  "chevron-right.svg",
  "arrow-up.svg",
  "arrow-down.svg",
  "list-selection.svg",
  "close.svg",
  "replace.svg",
  "replace-all.svg",
];
let failed = 0;
function ok(cond, name) {
  if (!cond) {
    failed += 1;
    console.error("FAIL", name);
    return;
  }
  console.log("ok  ", name);
}

requiredImgs.forEach(function (name) {
  ok(html.includes(`assets/codicons/${name}`), "markup references " + name);
});
ok(!html.includes("find-bar-sprite"), "no hand-drawn sprite");
ok(html.includes('placeholder="Find (↑↓ for history)"'), "find placeholder");
ok(html.includes('placeholder="Replace"'), "replace placeholder");
ok(html.includes('id="find-toggle-replace"') && !html.match(/find-toggle-replace[^>]*title=/), "expand chevron has no title");

if (failed) process.exit(1);
console.log("\nall passed");