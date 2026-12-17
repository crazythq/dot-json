"use strict";
require("../lib/json-core.js");
require("../lib/tree-edit.js");
const core = globalThis.DotJSONCore;
const edit = globalThis.DotJSONTreeEdit;
if (!edit || !edit.unwrapNodeById) { console.error("unwrap missing"); process.exit(1); }
let failed = 0;
function assertEqual(a, e, name) { if (JSON.stringify(a) !== JSON.stringify(e)) { failed += 1; console.error("FAIL", name, a, e); return; } console.log("ok  ", name); }
function assertOk(cond, name) { if (!cond) { failed += 1; console.error("FAIL", name); return; } console.log("ok  ", name); }
const built = core.buildRootTree('{"outer":{"x":1,"y":2},"z":3}');
const un = edit.unwrapNodeById(built.root, "0.0");
assertOk(un.ok, "unwrap nested ok");
assertEqual(un.value, { x: 1, y: 2, z: 3 }, "unwrap splices");
const built2 = core.buildRootTree('{"a":1,"b":{"c":2}}');
const un2 = edit.unwrapNodeById(built2.root, "0");
assertOk(un2.ok, "unwrap root multi ok");
assertOk(Array.isArray(un2.value) && un2.value.length === 2, "root multi list");
const built3 = core.buildRootTree("[1,2]");
const un3 = edit.unwrapNodeById(built3.root, "0");
assertOk(!un3.ok && un3.error === "rootAlreadyList", "root array multi fails");
const built4 = core.buildRootTree('{"a":[1,2]}');
const un4 = edit.unwrapNodeById(built4.root, "0.0");
assertOk(!un4.ok && un4.error === "arrayNode", "array node fails");
if (failed) process.exit(1);
console.log("all passed");
