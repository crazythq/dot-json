"use strict";
require("../lib/paste-expansion.js");
const { isFullDocumentPaste } = globalThis.DotJSONPasteExpansion;

let failed = 0;
function assertEqual(a, e, name) {
  if (a !== e) {
    failed += 1;
    console.error("FAIL", name, "expected", e, "actual", a);
    return;
  }
  console.log("ok  ", name);
}

assertEqual(isFullDocumentPaste("", 0, 0), true, "empty doc");
assertEqual(isFullDocumentPaste("abc", 0, 3), true, "full selection");
assertEqual(isFullDocumentPaste("abc", 0, 2), false, "partial selection");
assertEqual(isFullDocumentPaste("abc", 1, 1), false, "caret in middle");
assertEqual(isFullDocumentPaste("abc", 3, 3), false, "caret at end");

if (failed) process.exit(1);
console.log("all passed");
