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
assertEqual(
  core.repair("{url=https://x.com?a=1&b=2, name=n}"),
  '{"url":"https://x.com?a=1&b=2","name":"n"}',
  "repair keeps equals inside url value"
);
const messagePayload = "{fileName=null, msgType=image, dashscopeOssUrl=oss://dashscope-instant/16a39ed26f1251b160043e6d94e49a19/2026-12-15/4386b071-3bec-9357-830b-fc17c2b2fc15/12278752782561306620_1796835362164_external.jpg, sessionName=null, msgSender=wm8A0kCAAAhs8GyzAy3xI6MlcFTXhv5A, msgId=12278752782561306620_1796835362164_external, remarkName=null, sessionId=h0000000000001122710131964035072, title=null, arkFileId=file-20261215155442-pqs6k, pdfImageList=null, target=false, slotHistory=[{category=农户自产自销证明, slots=[{label=农户姓名, optionals=[闵三友], type=文本, llmValue=闵三友, dictionaryContent=[]}, {label=身份证号, optionals=[452329196512211437], type=文本, llmValue=452329196512211437, dictionaryContent=[]}], chatDataFile={fileName=12278752782561306620_1796835362164_external.jpg, fileSize=2074652, angle=0, isHandwriting=true, hasAngleDetector=false, url=https://file.satp.cn/v3/6f4k1xYKywSCqHSw.h0000000000001129803588372553728.jpg?tenant=, fileId=h0000000000001129803588372553728}}], additionalPrompt=null, subMsgType=null, msgContent=null, chatDataFile={fileName=12278752782561306620_1796835362164_external.jpg, size=null, fileSize=2074652, isHandwriting=true, angle=0, hasAngleDetector=false, mimetype=null, arkFileId=null, url=https://file.satp.cn/v3/6f4k1xYKywSCqHSw.h0000000000001129803588372553728.jpg?tenant=, fileBase64=null, fileId=h0000000000001129803588372553728}, nickname=null, msgTime=1796835358000, id=h0000000000001129803576073191424, fileBase64=null}";
const repairedPayload = core.repair(messagePayload);
JSON.parse(repairedPayload);
assertEqual(
  repairedPayload.includes('"url":"https://file.satp.cn/v3/6f4k1xYKywSCqHSw.h0000000000001129803588372553728.jpg?tenant="'),
  true,
  "repair keeps tenant query in url"
);
assertEqual(repairedPayload.includes('"target":"false"'), true, "repair keeps false as string");
assertEqual(repairedPayload.includes('"optionals":["闵三友"]'), true, "repair keeps chinese array value");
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
