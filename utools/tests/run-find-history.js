"use strict";
require("../lib/find-history.js");
const { createFindHistory } = globalThis.DotJSONFindHistory;

let failed = 0;
function assertEqual(a, e, name) {
  if (JSON.stringify(a) !== JSON.stringify(e)) {
    failed += 1;
    console.error("FAIL", name, "expected", e, "actual", a);
    return;
  }
  console.log("ok  ", name);
}

const h = createFindHistory(3);
h.push("");
assertEqual(h.snapshot().items, [], "empty not pushed");
h.push("a");
h.push("b");
h.push("a");
assertEqual(h.snapshot().items, ["b", "a"], "dedupe moves to end");
h.push("c");
h.push("d");
assertEqual(h.snapshot().items, ["a", "c", "d"], "max size 3");

let r = h.step(-1, "draft");
assertEqual(r.value, "d", "up from draft -> newest");
r = h.step(-1, r.value);
assertEqual(r.value, "c", "up again -> older");
r = h.step(-1, r.value);
assertEqual(r.value, "a", "up again -> oldest");
r = h.step(-1, r.value);
assertEqual(r.value, "a", "up at oldest clamps");
r = h.step(1, r.value);
assertEqual(r.value, "c", "down -> newer");
r = h.step(1, r.value);
assertEqual(r.value, "d", "down -> newest");
r = h.step(1, r.value);
assertEqual(r.value, "draft", "down past newest restores draft");
assertEqual(r.cursor, null, "cursor cleared after restore draft");

const h2 = createFindHistory(10);
h2.push("only");
r = h2.step(1, "x");
assertEqual(r.value, "only", "down from draft with history goes to first");

if (failed) process.exit(1);
console.log("all passed");
