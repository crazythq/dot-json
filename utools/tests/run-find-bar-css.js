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
need(/\.editor-find-slot[\s\S]*?justify-content:\s*flex-end/.test(css), "compact widget aligned right");
need(css.includes(".editor-workspace"), "editor workspace below find bar");
const barRule = css.match(/\.editor-find-bar\s*\{[^}]*\}/);
need(barRule && !barRule[0].includes("position: absolute"), "find bar not floating over editor");
need(barRule && barRule[0].includes("position: relative"), "find bar in normal flow");
need(barRule[0].includes("418px"), "compact fixed max width card");
need(barRule[0].includes("box-shadow"), "widget shadow");
need(barRule[0].includes("border:") || barRule[0].includes("border: "), "widget border");
need(!/\n\.editor-find-bar\s*\{[^}]*width:\s*100%/.test(css), "find bar not full-width strip");
need(/\.editor-workspace[\s\S]*?flex:\s*1/.test(css), "editor fills space below find slot");

if (failed) process.exit(1);
console.log("\nall passed");