const assert = require("assert");
const path = require("path");
const vm = require("vm");
const fs = require("fs");

const sandbox = { console, module: { exports: {} }, exports: {}, require };
sandbox.global = sandbox;
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "lib", "json-core.js"), "utf8"), sandbox, { filename: "json-core.js" });
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "lib", "format-convert.js"), "utf8"), sandbox, { filename: "format-convert.js" });
const FC = sandbox.DotJSONFormatConvert;

function ok(cond, msg) { assert.ok(cond, msg); console.log("ok  ", msg); }

const yaml = FC.toYAML('{"b":1,"a":true}');
ok(yaml.indexOf("b:") < yaml.indexOf("a:"), "yaml key order");
ok(FC.toYAML("[1,2]").indexOf("- 1") >= 0, "yaml top array");

let failed = false;
try { FC.toTOML("[1]"); } catch (e) { failed = true; }
ok(failed, "toml rejects top array");
ok(FC.toTOML('{"a":null}').indexOf('a = ""') >= 0, "toml null empty string");

failed = false;
try { FC.toXML("[1]"); } catch (e) { failed = true; }
ok(failed, "xml rejects top array");
ok(FC.toXML('{"hello":"world"}').indexOf("<hello>world</hello>") >= 0, "xml wraps");

const Size = (function(){
  const s = { console };
  s.global = s; s.window = s; s.globalThis = s;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "lib", "json-size.js"), "utf8"), s, { filename: "json-size.js" });
  return s.DotJSONSize;
})();
ok(Size.LARGE_JSON_THRESHOLD_BYTES === 819200, "threshold");
ok(Size.isLargeJSON(819200) === false, "exact not large");
ok(Size.isLargeJSON(819201) === true, "over is large");

console.log("\nall passed");
