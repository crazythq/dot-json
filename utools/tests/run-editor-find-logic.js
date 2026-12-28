"use strict";

require("../lib/editor-find-scope.js");
const { adjustScopeForReplacement } = globalThis.DotJSONEditorFindScope;

function preserveCase(template, original) {
  if (original && original === original.toUpperCase() && original !== original.toLowerCase()) {
    return template.toUpperCase();
  }
  if (original === String(original).toLowerCase()) return template.toLowerCase();
  if (
    original
    && original[0] === original[0].toUpperCase()
    && original.slice(1) === original.slice(1).toLowerCase()
  ) {
    return template ? template[0].toUpperCase() + template.slice(1).toLowerCase() : template;
  }
  return template;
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

ok(preserveCase("item", "Data") === "Item", "preserve case title");
ok(preserveCase("item", "DATA") === "ITEM", "preserve case upper");
ok(preserveCase("item", "data") === "item", "preserve case lower");

const shrunk = adjustScopeForReplacement({ start: 5, end: 10 }, 6, 8, 1);
ok(shrunk.start === 5 && shrunk.end === 9, "shrink scope when delete inside pinned range");

const wholeWordRe = (q) => new RegExp(`\\b${q.replace(/[.*+?^${}()|[\\]\\\\]/g, "\\$&")}\\b`, "gi");
const text = "data foo data bar data";
const matches = [];
let m;
const re = wholeWordRe("data");
while ((m = re.exec(text)) !== null) matches.push(m.index);
ok(matches.length === 3, "whole word three matches");

if (failed) process.exit(1);
console.log("\nall passed");