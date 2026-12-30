"use strict";

// 从 main.js 抽取 collectEditorOffsets，验证大小写不敏感查找的 offset 始终落在原文空间。
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const source = fs.readFileSync(path.join(__dirname, "../app/main.js"), "utf8");

function extract(name) {
  const start = source.indexOf("function " + name + "(");
  if (start < 0) throw new Error("missing " + name);
  let i = source.indexOf("{", start);
  let depth = 0;
  for (; i < source.length; i += 1) {
    if (source[i] === "{") depth += 1;
    if (source[i] === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error("unclosed " + name);
}

let toggles = {};
globalThis.findToggleOn = function (id) {
  return !!toggles[id];
};
globalThis.state = { editorFindSelectionScope: null };
globalThis.els = { editor: { selectionStart: 0, selectionEnd: 0 } };

vm.runInThisContext(extract("collectEditorOffsets"));
const collect = globalThis.collectEditorOffsets;

let failed = 0;
function assertEqual(actual, expected, name) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    failed += 1;
    console.error("FAIL", name, "expected", JSON.stringify(expected), "actual", JSON.stringify(actual));
    return;
  }
  console.log("ok  ", name);
}

function ranges(text, query) {
  return collect(text, query).map(function (o) {
    return [o.start, o.end];
  });
}

// İ 小写化后变成两个码元（i + U+0307），用折叠后的下标切原文会错位。
assertEqual(ranges("\u0130 x", "x"), [[2, 3]], "case-insensitive offset stays in source text");
assertEqual(ranges("Hello hello", "HELLO"), [[0, 5], [6, 11]], "case-insensitive finds both");

toggles = { "find-case": true };
assertEqual(ranges("Hello hello", "hello"), [[6, 11]], "match-case finds only exact case");

toggles = { "find-regex": true };
assertEqual(ranges("a1 b2", "[ab](\\d)"), [[0, 2], [3, 5]], "regex branch still matches");
