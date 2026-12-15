"use strict";

require("../../utools/lib/json-core.js");
const core = globalThis.DotJSONCore;
if (!core) {
  console.error("DotJSONCore missing after require");
  process.exit(1);
}

let failed = 0;

function assertEqual(actual, expected, name) {
  if (actual !== expected) {
    failed += 1;
    console.error(`FAIL ${name}\n  expected: ${JSON.stringify(expected)}\n  actual:   ${JSON.stringify(actual)}`);
    return;
  }
  console.log(`ok   ${name}`);
}

function assertThrows(fn, name) {
  try {
    fn();
    failed += 1;
    console.error(`FAIL ${name} (expected throw)`);
  } catch (_err) {
    console.log(`ok   ${name}`);
  }
}

// —— format / minify（对照 mac JSONFormatterTests 语义）——
assertEqual(
  core.format('{"b":1,"a":2,"z":{"m":1,"k":2}}', "twoSpaces"),
  '{\n  "b": 1,\n  "a": 2,\n  "z": {\n    "m": 1,\n    "k": 2\n  }\n}',
  "format keeps source key order with twoSpaces"
);

assertEqual(
  core.format('{"a":1}', "tab").includes("\t"),
  true,
  "format tab indent contains tab"
);

assertEqual(core.format("{}", "fourSpaces"), "{}", "format empty object");
assertEqual(core.format("[]", "fourSpaces"), "[]", "format empty array");
assertEqual(core.format("42", "fourSpaces"), "42", "format number");
assertEqual(core.format("true", "fourSpaces"), "true", "format bool");
assertEqual(core.format("null", "fourSpaces"), "null", "format null");

assertEqual(
  core.minify('{\n  "a": 1,\n  "b": 2\n}'),
  '{"a":1,"b":2}',
  "minify compact"
);

assertThrows(() => core.format("", "fourSpaces"), "format empty throws");
assertThrows(() => core.format("{bad", "fourSpaces"), "format invalid throws");

// —— repair（对照 mac JSONRepairerTests 核心用例）——
assertEqual(
  core.repair("{\n  \"enabled\": true\n}\n"),
  "{\n  \"enabled\": true\n}\n",
  "repair preserves valid JSON"
);

assertEqual(
  core.repair("{'enabled': True, 'items': [None, {'ok': False}]}"),
  '{"enabled": true, "items": [null, {"ok": false}]}',
  "repair nested python collections"
);

assertEqual(
  core.repair("{'message': 'True None False', 'TrueValue': True}"),
  '{"message": "True None False", "TrueValue": true}',
  "repair keeps token words inside strings"
);

assertEqual(
  core.repair("{\n  'items': [1, 2,],\n  'ok': True,\n}\n"),
  '{\n  "items": [1, 2],\n  "ok": true\n}\n',
  "repair trailing commas without reformatting layout aggressively"
);

assertEqual(
  core.repair("Result:\n```python\n{\n  'ok': True,\n}\n```\n"),
  '{\n  "ok": true\n}\n',
  "repair extracts markdown fence"
);

assertThrows(
  () => core.repair("```json\n{}\n```\n```json\n[]\n```"),
  "repair rejects multiple fences"
);

assertThrows(() => core.repair("{'x': NaN}"), "repair rejects NaN");

assertEqual(
  core.repair("{fileName=12.1签字单.zip, msgType=file, sessionName=null, msgSender=9000001632669}"),
  '{"fileName":"12.1签字单.zip","msgType":"file","sessionName":null,"msgSender":"9000001632669"}',
  "repair equals object keeps numbers as strings"
);
assertEqual(
  core.repair("{name=hello, world, age=1}"),
  '{"name":"hello, world","age":"1"}',
  "repair keeps comma inside equals value"
);
assertThrows(
  () => core.repair("{url=https://x.com?a=1&b=2, name=n}"),
  "repair rejects equals inside value"
);
assertEqual(
  core.repair("{a={b=1}, tags=[x, y]}"),
  '{"a":{"b":"1"},"tags":["x","y"]}',
  "repair nested equals object and array"
);
assertEqual(core.repair("[True, False]"), "[true, false]", "repair python array without equals");
assertEqual(core.repair("[1, 2,]"), "[1, 2]", "repair trailing comma array stays numbers");
assertEqual(core.repair("[1, a, True]"), '["1","a","True"]', "repair array when python repair fails");
assertEqual(core.repair("{a=1}}"), '{"a":"1"}', "repair strips extra closing brace");
assertEqual(core.repair("{{a=1}}"), '{"a":"1"}', "repair strips wrapping braces");
assertEqual(core.repair("{a={b=1}}"), '{"a":{"b":"1"}}', "repair keeps nested equals object");
assertEqual(core.repair("{a=1} {b=2}"), '{"a":"1"}\n{"b":"2"}', "repair several values one per line");
assertEqual(core.repair('{"a": 1} {"b": 2}'), '{"a": 1}\n{"b": 2}', "repair keeps valid json segments");
assertEqual(core.repair("{a=1} {'b': True}"), '{"a":"1"}\n{"b": true}', "repair mixes equals and python");
assertEqual(core.repair("see {a=1} end"), '{"a":"1"}', "repair extracts equals object from prose");
assertThrows(() => core.repair("see {a=1} and {b=2}"), "repair rejects two objects in prose");
assertEqual(
  core.repair("{source=chat, placeholder={image:2}, target=True}"),
  '{"source":"chat","placeholder":"{image:2}","target":"True"}',
  "repair keeps brace literal without equals as string"
);
assertEqual(core.repair("{ok=True, n=None, z=null}"), '{"ok":"True","n":"None","z":null}', "repair true and none as strings");
assertEqual(core.repair("{a=}"), '{"a":""}', "repair empty equals value");
assertEqual(core.repair("{a=1, b=2, a=3}"), '{"a":"3","b":"2"}', "repair duplicate key keeps later value");
assertThrows(() => core.repair("{=1}"), "repair rejects empty key");
assertEqual(
  core.format('{"b":"2"}\n{"a":"1"}', "fourSpaces"),
  '{\n    "b": "2"\n}\n{\n    "a": "1"\n}',
  "format each json line"
);
assertEqual(core.minify('{"b":2}\n{"a":1}'), '{"b":2}\n{"a":1}', "minify each json line");

// —— tree / path / copyValue ——
const built = core.buildRootTree('{"name":"Alice","age":30}');
assertEqual(built.ok, true, "buildRootTree ok");
assertEqual(built.root.jsonPath, "$", "root path is $");
const age = built.root.children.find((c) => c.key === "age");
const name = built.root.children.find((c) => c.key === "name");
assertEqual(!!age && !!name, true, "children include age and name");
assertEqual(age.jsonPath, "$.age", "age path");
assertEqual(name.jsonPath, "$.name", "name path");
assertEqual(core.copyValueText(name), "Alice", "copyValue strips string quotes");

const arr = core.buildRootTree("[10,20]");
assertEqual(arr.root.children[0].jsonPath, "$[0]", "array index path");

// —— parseErrorLine（V8 position → 行号）——
assertEqual(core.parseErrorLine("{invalid"), 1, "error line");
assertEqual(
  core.parseErrorLine('{\n  "a": 1,\n  invalid\n}'),
  3,
  "error line multiline"
);
assertEqual(core.parseErrorLine(""), null, "error line empty returns null");

if (failed) {
  console.error(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
