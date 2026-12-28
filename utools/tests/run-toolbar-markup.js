"use strict";
const fs = require("fs");
const path = require("path");

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
const css = fs.readFileSync(path.join(__dirname, "..", "index.css"), "utf8");
let failed = 0;
function ok(cond, name) {
  if (!cond) {
    failed += 1;
    console.error("FAIL", name);
    return;
  }
  console.log("ok  ", name);
}

const editRow = html.match(/<div class="toolbar-row toolbar-row-edit">[\s\S]*?<\/div>\s*<div class="toolbar-row toolbar-row-files">/);
ok(editRow, "edit toolbar row before files row");
ok(!editRow[0].includes('id="btn-open"'), "file buttons not on edit row");
ok(html.includes("toolbar-row-files"), "files toolbar row");
ok(/toolbar-row-files[\s\S]*id="btn-open"[\s\S]*id="btn-settings"[\s\S]*id="status"/.test(html), "file buttons and status on second row");
ok(html.indexOf("toolbar-row-files") > html.indexOf("toolbar-row-edit"), "files row after edit row");

const btnOpen = html.indexOf('id="btn-open"');
const btnDiff = html.indexOf('id="btn-diff"');
ok(btnDiff < btnOpen, "open after diff in document order");

ok(css.includes(".toolbar-row-files .status") && css.includes("margin-left: auto"), "status right on files row");

if (failed) process.exit(1);
console.log("\nall passed");