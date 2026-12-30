"use strict";

// JSONL 写回：保留原始换行风格（CRLF）与尾随换行，不再统一成 LF 且丢掉末尾换行。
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

vm.runInThisContext(extract("jsonlFullText"));
const full = globalThis.jsonlFullText;

let failed = 0;
function assertEqual(actual, expected, name) {
  if (actual !== expected) {
    failed += 1;
    console.error("FAIL", name, JSON.stringify(expected), JSON.stringify(actual));
    return;
  }
  console.log("ok  ", name);
}

function makeDoc(rawLines, original, eol) {
  return {
    jsonlMode: {
      lines: rawLines.map(function (t) {
        return { rawText: t };
      }),
      source: original,
      eol: eol,
    },
  };
}

assertEqual(
  full(makeDoc(['{"a":1}', '{"b":2}'], '{"a":1}\r\n{"b":2}\r\n', "\r\n")),
  '{"a":1}\r\n{"b":2}\r\n',
  "write-back keeps CRLF and trailing newline"
);
assertEqual(
  full(makeDoc(['{"a":1}', '{"b":2}'], '{"a":1}\n{"b":2}', "\n")),
  '{"a":1}\n{"b":2}',
  "write-back keeps LF without adding a trailing newline"
);
