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
need(css.includes(".editor-find-slot"), "find bar in document flow slot");
need(css.includes(".editor-workspace"), "editor workspace below find bar");
const barRule = css.match(/\.editor-find-bar\s*\{[^}]*\}/);
need(barRule && !barRule[0].includes("position: absolute"), "find bar rule not absolutely positioned");
need(barRule && barRule[0].includes("position: relative"), "find bar in normal flow");
need(barRule[0].includes("width: 100%"), "find bar full width grok layout");
need(!barRule[0].includes("418px"), "find bar not fixed 418px card");
need(css.includes(".find-toolbar-replace") && css.includes("width: 45px"), "replace actions compact strip");

if (failed) process.exit(1);
console.log("\nall passed");