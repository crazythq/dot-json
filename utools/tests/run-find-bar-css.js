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
need(css.includes(".find-field-cluster") && css.includes(".find-inline-toggles"), "vscode inline toggles");
need(css.includes(".editor-find-bar") && css.includes("right: 12px") && css.includes("left: auto"), "top-right widget");

if (failed) process.exit(1);
console.log("\nall passed");