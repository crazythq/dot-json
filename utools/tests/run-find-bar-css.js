"use strict";
const fs = require("fs");
const path = require("path");

const css = fs.readFileSync(path.join(__dirname, "..", "index.css"), "utf8");
let failed = 0;
function need(cond, name) {
  if (!cond) {
    failed += 1;
    console.error("FAIL", name);
    return;
  }
  console.log("ok  ", name);
}

need(/\.editor-find-bar\[hidden\][\s\S]*?display:\s*none\s*!important/.test(css), "find bar hidden rule");
need(/\.editor-replace-row\[hidden\][\s\S]*?display:\s*none\s*!important/.test(css), "replace row hidden rule");
need(css.includes("overflow-x: auto") && css.includes(".editor-find-row"), "find row horizontal scroll");
need(css.includes("flex-shrink: 0") && css.includes(".find-count"), "count does not shrink");

if (failed) process.exit(1);
console.log("\nall passed");