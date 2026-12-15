"use strict";

const tools = require("../../utools/lib/mcp-tools.js");

let failed = 0;

function assertEqual(actual, expected, name) {
  const left = JSON.stringify(actual);
  const right = JSON.stringify(expected);
  if (left !== right) {
    failed += 1;
    console.error("FAIL " + name + "\n  expected: " + right + "\n  actual:   " + left);
    return;
  }
  console.log("ok   " + name);
}

function assertThrowsMessage(fn, fragment, name) {
  try {
    fn();
    failed += 1;
    console.error("FAIL " + name + " (expected throw)");
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    if (message.indexOf(fragment) === -1) {
      failed += 1;
      console.error(
        "FAIL " + name + "\n  expected fragment: " + fragment + "\n  actual: " + message
      );
      return;
    }
    console.log("ok   " + name);
  }
}

assertEqual(tools.MAX_TEXT_BYTES, 2000000, "byte limit");

assertEqual(
  tools.jsonFormat({ text: '{"b":1,"a":2}', indent: "twoSpaces" }),
  '{\n  "b": 1,\n  "a": 2\n}',
  "format twoSpaces keeps source key order"
);
assertEqual(
  tools.jsonFormat({ text: '{"a":1}' }),
  '{\n    "a": 1\n}',
  "format default fourSpaces"
);
assertEqual(tools.jsonFormat({ text: '{"a":1}', indent: "tab" }).includes("\t"), true, "format tab");
assertThrowsMessage(
  () => tools.jsonFormat({ text: "{}", indent: "nope" }),
  "indent 只能是 twoSpaces、fourSpaces 或 tab",
  "format rejects bad indent"
);
assertThrowsMessage(() => tools.jsonFormat({ text: "" }), "Empty input.", "format empty");
assertThrowsMessage(
  () => tools.jsonFormat({ text: "{bad" }),
  "Expected property name",
  "format invalid"
);
assertThrowsMessage(() => tools.jsonFormat({ text: 1 }), "text 必须是字符串", "format non-string");
assertThrowsMessage(
  () => tools.jsonFormat({ text: "a".repeat(2000001) }),
  "text 超过 2000000 字节",
  "format oversize"
);

assertEqual(tools.jsonMinify({ text: '{\n  "a": 1,\n  "b": 2\n}' }), '{"a":1,"b":2}', "minify");
assertEqual(
  tools.jsonMinify({ text: '{\\"type\\":\\"小数\\",\\n \\"validatedRange\\":\\"保留2位小数\\"}' }),
  '{"type":"小数","validatedRange":"保留2位小数"}',
  "minify pasted escapes"
);
assertEqual(
  tools.jsonMinify({
    text: JSON.stringify({
      content: [{ type: "text", text: '{"a":1}' }],
      structuredContent: { text: '{"a":1}' },
    }),
  }),
  '{"a":1}',
  "minify unwraps tool envelope"
);

assertEqual(
  tools.jsonRepair({ text: '{\n  "enabled": true\n}\n' }),
  '{\n  "enabled": true\n}\n',
  "repair keeps valid json"
);
assertEqual(
  tools.jsonRepair({ text: "{\n  'items': [1, 2,],\n  'ok': True,\n}\n" }),
  '{\n  "items": [1, 2],\n  "ok": true\n}\n',
  "repair trailing comma"
);
assertThrowsMessage(() => tools.jsonRepair({ text: "{'x': NaN}" }), "Unsupported identifier", "repair NaN");

assertEqual(
  tools.jsonToPython({ text: '{"a": {"b": [1, true, null]}}', indent: "fourSpaces" }),
  "{\n    'a': {\n        'b': [\n            1,\n            True,\n            None\n        ]\n    }\n}",
  "to python"
);
assertEqual(
  tools.pythonToJson({ text: "{'a': True, 'b': None}", indent: "twoSpaces" }),
  '{\n  "a": true,\n  "b": null\n}',
  "python to json"
);

const same = tools.jsonDiff({ left: '{"a":1}', right: '{ "a" : 1 }' });
assertEqual(same.show, true, "show defaults true");
assertEqual(same.body.rows, [], "equal rows empty");
assertEqual(same.body.left, { repaired: false }, "equal left not repaired");
assertEqual(Object.prototype.hasOwnProperty.call(same.body.left, "text"), false, "valid side omits text");
assertEqual(Object.prototype.hasOwnProperty.call(same.body, "presented"), false, "pure diff omits presented");

const changed = tools.jsonDiff({
  left: '{"a": 1,}',
  right: '{"a": 2, "b": 3}',
  show: false,
});
assertEqual(changed.show, false, "show false");
assertEqual(changed.body.left, { repaired: true, text: '{\n    "a": 1\n}' }, "left repaired pretty");
assertEqual(changed.body.right, { repaired: false }, "right already json");
assertEqual(changed.body.rows, [
  { kind: "change", path: "a", leftValue: 1, rightValue: 2 },
  { kind: "add", path: "b", leftValue: null, rightValue: 3 },
], "add and change rows");

const removed = tools.jsonDiff({ left: '{"a":1,"b":2}', right: '{"a":1}', show: true });
assertEqual(removed.show, true, "show true");
assertEqual(
  removed.body.rows,
  [{ kind: "remove", path: "b", leftValue: 2, rightValue: null }],
  "remove row uses null"
);

const nested = tools.jsonDiff({
  left: '{"users":[{"name":"Ann"}]}',
  right: '{"users":[{"name":"Bob"}]}',
});
assertEqual(nested.body.rows[0].path, "users.0.name", "array path");
assertEqual(nested.body.rows[0].leftValue, "Ann", "array left");
assertEqual(nested.body.rows[0].rightValue, "Bob", "array right");

assertThrowsMessage(
  () => tools.jsonDiff({ left: "{bad", right: "{}" }),
  "left: Incomplete JSON object or array.",
  "bad left prefixed"
);
assertThrowsMessage(
  () => tools.jsonDiff({ left: "a".repeat(2000001), right: "{}" }),
  "left 超过 2000000 字节",
  "left oversize"
);
assertThrowsMessage(
  () => tools.jsonDiff({ left: "{}", right: "a".repeat(2000001) }),
  "right 超过 2000000 字节",
  "right oversize"
);
assertThrowsMessage(() => tools.jsonDiff({ left: "{}", right: "{}", show: "yes" }), "show 必须是布尔值", "show type");

const jsonl = tools.jsonlParse({ text: '{"a":1}\n\nnot-json\n{"b":2}' });
assertEqual(jsonl.lines.length, 3, "jsonl skips blank");
assertEqual(jsonl.lines[0], { index: 0, isValid: true, value: { a: 1 }, error: null }, "jsonl first");
assertEqual(jsonl.lines[1].index, 2, "jsonl physical index");
assertEqual(jsonl.lines[1].isValid, false, "jsonl invalid flag");
assertEqual(jsonl.lines[1].value, null, "jsonl invalid value");
assertEqual(typeof jsonl.lines[1].error === "string" && jsonl.lines[1].error.length > 0, true, "jsonl error text");
assertEqual(jsonl.lines[2], { index: 3, isValid: true, value: { b: 2 }, error: null }, "jsonl third");
assertEqual(tools.jsonlParse({ text: " \n\t" }), { lines: [] }, "jsonl blank document");

if (failed) process.exit(1);
