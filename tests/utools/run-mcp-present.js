"use strict";

const { createPresenter } = require("../../utools/lib/mcp-present.js");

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

async function assertRejects(fn, fragment, name) {
  try {
    await fn();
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

async function main() {
  const payload = { leftText: '{"a":1}', rightText: '{"a":2}' };

  global.window = {
    focused: 0,
    shown: null,
    showDotJSONDiff(data) {
      this.shown = data;
    },
    focus() {
      this.focused += 1;
    },
  };
  const redirects = [];
  await createPresenter({
    redirect(label) {
      redirects.push(label);
      return true;
    },
  }).present(payload);
  assertEqual(global.window.shown, payload, "direct show sends payload");
  assertEqual(redirects, ["dotjson"], "plugin is brought forward");
  assertEqual(global.window.focused, 0, "search window is not focused");

  global.window = { focus() {} };
  await assertRejects(
    () =>
      createPresenter({
        redirect() {
          return false;
        },
      }, { waitMs: 20 }).present(payload),
    "当前环境无法打开对比面板",
    "redirect failure names the panel"
  );

  let shown = null;
  global.window = {
    focus() {},
  };
  await createPresenter({
    redirect(label) {
      if (label !== "dotjson") throw new Error("bad label " + label);
      global.window.showDotJSONDiff = function (data) {
        shown = data;
      };
      return true;
    },
  }, { waitMs: 200 }).present(payload);
  assertEqual(shown, payload, "redirect waits until the page can show");

  global.window = { focus() {} };
  const late = createPresenter({
    redirect() {
      return true;
    },
  }, { waitMs: 30 });
  await late.present(payload);
  assertEqual(late.take(), payload, "redirect keeps pending until the page opens");

  if (failed) process.exit(1);
}

main().catch(function (err) {
  console.error(err);
  process.exit(1);
});
