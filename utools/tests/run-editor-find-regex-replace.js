"use strict";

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

vm.runInThisContext(extract("parseReplaceString"));
vm.runInThisContext(extract("substituteGroup"));
vm.runInThisContext(extract("regexReplacement"));

let failed = 0;
function assertEqual(actual, expected, name) {
  if (actual !== expected) {
    failed += 1;
    console.error("FAIL", name, JSON.stringify(actual), JSON.stringify(expected));
  } else {
    console.log("ok  ", name);
  }
}

function preserveCase(template) { return template; }

assertEqual(
  regexReplacement("$2:$1", { groups: ["ab-12", "ab", "12"] }, "ab-12", true, false, preserveCase),
  "12:ab",
  "regex replacement expands capture groups"
);
assertEqual(
  regexReplacement("$1", { groups: ["ab-12", "ab", "12"] }, "ab-12", false, false, preserveCase),
  "$1",
  "literal replacement keeps dollar text when regex is off"
);
assertEqual(
  regexReplacement("$&-$$", { groups: ["Name"] }, "Name", true, false, preserveCase),
  "Name-$",
  "regex replacement supports whole match and escaped dollar"
);

if (failed) process.exit(1);
console.log("all passed");
