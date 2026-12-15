# DotJSON uTools MCP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 uTools 插件增加 7 个纯文本 MCP 工具，并在 `json_diff` 成功且 `show` 不为 false 时打开主界面里已有的对比面板。

**Architecture:** `utools/lib/mcp-tools.js` 做校验和计算，不接触 `utools`。`preload.js` 在加载时 `registerTool`。`mcp-present.js` 只负责把左右文本交给主界面。展示复用 `index.html` 的 `#diff-panel`，不新建页面。

**Tech Stack:** 现有浏览器侧 IIFE 库、CommonJS、Node 契约测试、uTools `registerTool` / `redirect`。无新 npm 依赖。

**Spec:** `docs/superpowers/specs/2026-12-04-utools-mcp-design.md`

## Global Constraints

- 从当前分支新建 `feat/utools-mcp`。不在 `main` 上改。
- 未经用户明确要求，不要 `git commit`。
- 不读不写用户 JSON 文件，不改当前标签，不做「应用到一侧」。
- 每段文本 UTF-8 上限正好 `2000000` 字节。超限消息为 `字段 超过 2000000 字节`。
- `indent` 缺省 `fourSpaces`。非法值消息为 `indent 只能是 twoSpaces、fourSpaces 或 tab`。
- `show` 缺省 `true`。非布尔消息为 `show 必须是布尔值`。
- 纯函数不写 `presented` / `presentError`。这两个字段只由 preload 加到对比的 `body` 上。
- 对比先修左侧，左侧抛错后不再修右侧。修复失败消息以 `left: ` 或 `right: ` 开头。
- `index.html` 不加载 MCP 脚本。对比窗不使用主 `preload.js`。

## File Structure

| 文件 | 职责 |
|---|---|
| `utools/lib/mcp-tools.js` | 7 个纯函数 |
| `tests/utools/run-mcp-tools.js` | 契约测试 |
| `utools/plugin.json` | `tools` 声明 |
| `utools/lib/mcp-present.js` | 记下待展示文本，打开主界面或调用已加载面板 |
| `utools/app/main.js` | 外部展示填入 `#diff-panel` |
| `utools/preload.js` | 注册工具 |
| `scripts/pack-utools.js` | 发行清单 |
| `docs/utools-plugin.md` | MCP 说明 |

### 接口

```js
mcp.jsonFormat({ text: string, indent?: "twoSpaces"|"fourSpaces"|"tab" })
  -> { text: string }
mcp.jsonMinify({ text: string }) -> { text: string }
mcp.jsonRepair({ text: string }) -> { text: string }
mcp.jsonToPython({ text: string, indent?: ... }) -> { text: string }
mcp.pythonToJson({ text: string, indent?: ... }) -> { text: string }
mcp.jsonDiff({ left: string, right: string, show?: boolean })
  -> { show: boolean, body: { left: { repaired: boolean, text?: string }, right: {...}, rows: Row[] } }
mcp.jsonlParse({ text: string })
  -> { lines: Array<{ index: number, isValid: boolean, value: unknown, error: string|null }> }
Row = { kind: "add"|"remove"|"change", path: string, leftValue: unknown, rightValue: unknown }
```

---

### Task 0: 功能分支

- [ ] **Step 1: 新建分支**

在仓库根目录执行。当前分支不是 `main` 时，从当前 HEAD 建分支。工作区里已有的无关改动留在工作区，不要 `git add` 它们。

```bash
git branch --show-current
git checkout -b feat/utools-mcp
```

Expected: 输出新分支名 `feat/utools-mcp`。若 `feat/utools-mcp` 已存在，停下来问用户，不要覆盖。

---

### Task 1: 纯函数与契约测试

**Files:**
- Create: `utools/lib/mcp-tools.js`
- Test: `tests/utools/run-mcp-tools.js`

**Interfaces:**
- Consumes: `globalThis.DotJSONCore`、`DotJSONPython`、`DotJSONDiff`、`DotJSONL`（由对应 IIFE 在 require 时挂上）
- Produces: 上一节的 7 个函数和 `MAX_TEXT_BYTES === 2000000`

- [ ] **Step 1: 写失败测试**

创建 `tests/utools/run-mcp-tools.js`：

```js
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
  tools.jsonFormat({ text: '{"b":1,"a":2}', indent: "twoSpaces" }).text,
  '{\n  "a": 2,\n  "b": 1\n}',
  "format twoSpaces sorts keys"
);
assertEqual(
  tools.jsonFormat({ text: '{"a":1}' }).text,
  '{\n    "a": 1\n}',
  "format default fourSpaces"
);
assertEqual(tools.jsonFormat({ text: '{"a":1}', indent: "tab" }).text.includes("\t"), true, "format tab");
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

assertEqual(tools.jsonMinify({ text: '{\n  "a": 1,\n  "b": 2\n}' }).text, '{"a":1,"b":2}', "minify");

assertEqual(
  tools.jsonRepair({ text: '{\n  "enabled": true\n}\n' }).text,
  '{\n  "enabled": true\n}\n',
  "repair keeps valid json"
);
assertEqual(
  tools.jsonRepair({ text: "{\n  'items': [1, 2,],\n  'ok': True,\n}\n" }).text,
  '{\n  "items": [1, 2],\n  "ok": true\n}\n',
  "repair trailing comma"
);
assertThrowsMessage(() => tools.jsonRepair({ text: "{'x': NaN}" }), "Unsupported identifier", "repair NaN");

assertEqual(
  tools.jsonToPython({ text: '{"a": {"b": [1, true, null]}}', indent: "fourSpaces" }).text,
  "{\n    'a': {\n        'b': [\n            1,\n            True,\n            None\n        ]\n    }\n}",
  "to python"
);
assertEqual(
  tools.pythonToJson({ text: "{'a': True, 'b': None}", indent: "twoSpaces" }).text,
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
```

- [ ] **Step 2: 确认测试失败**

Run: `node tests/utools/run-mcp-tools.js`

Expected: 失败，模块文件不存在，退出码非 0。

- [ ] **Step 3: 实现 `utools/lib/mcp-tools.js`**

```js
"use strict";

require("./json-core.js");
require("./python-literal.js");
require("./json-diff.js");
require("./jsonl.js");

const MAX_TEXT_BYTES = 2000000;

const INDENT_KEYS = {
  twoSpaces: true,
  fourSpaces: true,
  tab: true,
};

function requireString(params, field) {
  const value = params ? params[field] : undefined;
  if (typeof value !== "string") {
    throw new Error(field + " 必须是字符串");
  }
  return value;
}

function assertSize(text, field) {
  if (Buffer.byteLength(text, "utf8") > MAX_TEXT_BYTES) {
    throw new Error(field + " 超过 2000000 字节");
  }
}

function indentArg(params) {
  if (!params || !Object.prototype.hasOwnProperty.call(params, "indent") || params.indent === undefined) {
    return "fourSpaces";
  }
  if (!INDENT_KEYS[params.indent]) {
    throw new Error("indent 只能是 twoSpaces、fourSpaces 或 tab");
  }
  return params.indent;
}

function showArg(params) {
  if (!params || !Object.prototype.hasOwnProperty.call(params, "show") || params.show === undefined) {
    return true;
  }
  if (typeof params.show !== "boolean") {
    throw new Error("show 必须是布尔值");
  }
  return params.show;
}

function jsonFormat(params) {
  const text = requireString(params, "text");
  assertSize(text, "text");
  return { text: globalThis.DotJSONCore.format(text, indentArg(params)) };
}

function jsonMinify(params) {
  const text = requireString(params, "text");
  assertSize(text, "text");
  return { text: globalThis.DotJSONCore.minify(text) };
}

function jsonRepair(params) {
  const text = requireString(params, "text");
  assertSize(text, "text");
  return { text: globalThis.DotJSONCore.repair(text) };
}

function jsonToPython(params) {
  const text = requireString(params, "text");
  assertSize(text, "text");
  return { text: globalThis.DotJSONPython.toPython(text, indentArg(params)) };
}

function pythonToJson(params) {
  const text = requireString(params, "text");
  assertSize(text, "text");
  return { text: globalThis.DotJSONPython.toJSON(text, indentArg(params)) };
}

function repairSide(text, side) {
  const core = globalThis.DotJSONCore;
  const parsed = core.tryParse(text);
  if (parsed.ok) return { repaired: false, value: parsed.value };
  try {
    const repairedText = core.repair(text);
    const again = core.tryParse(repairedText);
    if (!again.ok) throw new Error(again.error || "无法修复");
    return {
      repaired: true,
      value: again.value,
      text: core.format(JSON.stringify(again.value), "fourSpaces"),
    };
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    throw new Error(side + ": " + message);
  }
}

function publicRow(row) {
  return {
    kind: row.kind,
    path: row.path,
    leftValue: row.leftValue === undefined ? null : row.leftValue,
    rightValue: row.rightValue === undefined ? null : row.rightValue,
  };
}

function jsonDiff(params) {
  const leftText = requireString(params, "left");
  const rightText = requireString(params, "right");
  assertSize(leftText, "left");
  assertSize(rightText, "right");
  const show = showArg(params);
  const left = repairSide(leftText, "left");
  const right = repairSide(rightText, "right");
  const compared = globalThis.DotJSONDiff.compare(
    JSON.stringify(left.value),
    JSON.stringify(right.value)
  );
  return {
    show: show,
    body: {
      left: left.repaired ? { repaired: true, text: left.text } : { repaired: false },
      right: right.repaired ? { repaired: true, text: right.text } : { repaired: false },
      rows: compared.rows.map(publicRow),
    },
  };
}

function jsonlParse(params) {
  const text = requireString(params, "text");
  assertSize(text, "text");
  const parsed = globalThis.DotJSONL.parse(text);
  return {
    lines: parsed.lines.map(function (line, at) {
      if (!line.isValid) {
        let error = "不是合法 JSON";
        try {
          JSON.parse(line.rawText);
        } catch (err) {
          error = err && err.message ? err.message : String(err);
        }
        return { index: line.index, isValid: false, value: null, error: error };
      }
      return {
        index: line.index,
        isValid: true,
        value: parsed.parseLine(at),
        error: null,
      };
    }),
  };
}

module.exports = {
  MAX_TEXT_BYTES: MAX_TEXT_BYTES,
  jsonFormat: jsonFormat,
  jsonMinify: jsonMinify,
  jsonRepair: jsonRepair,
  jsonToPython: jsonToPython,
  pythonToJson: pythonToJson,
  jsonDiff: jsonDiff,
  jsonlParse: jsonlParse,
};
```

- [ ] **Step 4: 确认测试通过**

Run: `node tests/utools/run-mcp-tools.js`

Expected: 每一行以 `ok` 开头，退出码 0。

---

### Task 2: 声明工具并注册

**Files:**
- Modify: `utools/plugin.json`
- Create: `utools/lib/mcp-present.js`
- Modify: `utools/app/main.js`
- Modify: `utools/preload.js`

**Interfaces:**
- Consumes: Task 1 的 `jsonFormat`、`jsonMinify`、`jsonRepair`、`jsonToPython`、`pythonToJson`、`jsonDiff`、`jsonlParse`
- Produces: `createPresenter(utoolsApi).present({ leftText, rightText, repairedLeft, repairedRight, rowCount })`；页面函数 `window.showDotJSONDiff(payload)`；`window.services.takePendingDiff()`

- [ ] **Step 1: 在 `plugin.json` 顶层、`features` 同级加入 `tools`**

`features` 数组的 `]` 后面加逗号，再写 `tools`。`additionalProperties` 都是 `false`。名字与下表一致。

```json
"tools": {
  "json_format": {
    "description": "把 JSON 文本格式化并按键名排序。indent 可选 twoSpaces、fourSpaces、tab，缺省 fourSpaces。只处理传入文本，不读不写文件。",
    "inputSchema": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "text": { "type": "string", "description": "要格式化的 JSON 文本" },
        "indent": {
          "type": "string",
          "enum": ["twoSpaces", "fourSpaces", "tab"],
          "description": "缩进。缺省 fourSpaces，即 4 个空格"
        }
      },
      "required": ["text"]
    },
    "outputSchema": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "text": { "type": "string", "description": "格式化后的 JSON" }
      },
      "required": ["text"]
    }
  },
  "json_minify": {
    "description": "把 JSON 文本压缩成紧凑的一行。只处理传入文本，不读不写文件。",
    "inputSchema": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "text": { "type": "string", "description": "要压缩的 JSON 文本" }
      },
      "required": ["text"]
    },
    "outputSchema": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "text": { "type": "string", "description": "压缩后的 JSON" }
      },
      "required": ["text"]
    }
  },
  "json_repair": {
    "description": "修复 Markdown 围栏、Python 的 True/False/None、尾逗号和单引号。原文已是合法 JSON 时原样返回。修不好就失败。不读不写文件。",
    "inputSchema": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "text": { "type": "string", "description": "要修复的文本" }
      },
      "required": ["text"]
    },
    "outputSchema": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "text": { "type": "string", "description": "修复后的文本" }
      },
      "required": ["text"]
    }
  },
  "json_to_python": {
    "description": "把 JSON 转成 Python 字面量。解析失败时先按 DotJSON 规则修复再转换。indent 可选，缺省 fourSpaces。不读不写文件。",
    "inputSchema": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "text": { "type": "string", "description": "JSON 或可修复文本" },
        "indent": {
          "type": "string",
          "enum": ["twoSpaces", "fourSpaces", "tab"],
          "description": "缩进。缺省 fourSpaces"
        }
      },
      "required": ["text"]
    },
    "outputSchema": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "text": { "type": "string", "description": "Python 字面量" }
      },
      "required": ["text"]
    }
  },
  "python_to_json": {
    "description": "把 Python 字面量或宽松 JSON 转成排版后的 JSON。indent 可选，缺省 fourSpaces。不读不写文件。",
    "inputSchema": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "text": { "type": "string", "description": "Python 字面量或 JSON 文本" },
        "indent": {
          "type": "string",
          "enum": ["twoSpaces", "fourSpaces", "tab"],
          "description": "缩进。缺省 fourSpaces"
        }
      },
      "required": ["text"]
    },
    "outputSchema": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "text": { "type": "string", "description": "排版后的 JSON" }
      },
      "required": ["text"]
    }
  },
  "json_diff": {
    "description": "对比左右两段 JSON 的结构差异。每一侧先自动修复。返回增删改列表。show 缺省 true，在本机打开 DotJSON 对比窗口；false 只返回数据。不修改当前标签，不把差异写回某一侧，不读不写文件。",
    "inputSchema": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "left": { "type": "string", "description": "左侧文本" },
        "right": { "type": "string", "description": "右侧文本" },
        "show": { "type": "boolean", "description": "是否弹出本机对比窗口。缺省 true" }
      },
      "required": ["left", "right"]
    },
    "outputSchema": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "left": { "type": "object", "description": "左侧是否修复；修复时含 text" },
        "right": { "type": "object", "description": "右侧是否修复；修复时含 text" },
        "rows": { "type": "array", "description": "kind、path、leftValue、rightValue" },
        "presented": { "type": "boolean", "description": "本机对比窗是否已打开" },
        "presentError": { "type": "string", "description": "要求弹窗但未打开时的原因" }
      },
      "required": ["left", "right", "rows", "presented"]
    }
  },
  "jsonl_parse": {
    "description": "解析 JSONL 文本。跳过纯空白行。返回每行的原文行号、是否合法、解析值或错误。适合检查小段记录。不读不写文件，不做逐条浏览。",
    "inputSchema": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "text": { "type": "string", "description": "整段 JSONL 文本" }
      },
      "required": ["text"]
    },
    "outputSchema": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "lines": { "type": "array", "description": "index、isValid、value、error" }
      },
      "required": ["lines"]
    }
  }
}
```

- [ ] **Step 2: 创建 `utools/lib/mcp-present.js`**

页面已挂上 `window.showDotJSONDiff` 时直接调用，并 `showMainWindow`。否则记下内容，用 `utools.redirect("dotjson")` 打开主界面。

```js
"use strict";

function createPresenter(utoolsApi) {
  let pending = null;

  function take() {
    const current = pending;
    pending = null;
    return current;
  }

  function present(payload) {
    pending = payload;
    if (typeof window.showDotJSONDiff === "function") {
      window.showDotJSONDiff(payload);
      pending = null;
      if (utoolsApi && typeof utoolsApi.showMainWindow === "function") {
        utoolsApi.showMainWindow();
      }
      return;
    }
    if (!utoolsApi || typeof utoolsApi.redirect !== "function" || !utoolsApi.redirect("dotjson")) {
      pending = null;
      throw new Error("当前环境无法打开对比窗口");
    }
  }

  return { present: present, take: take };
}

module.exports = { createPresenter: createPresenter };
```

- [ ] **Step 3: 在 `utools/app/main.js` 增加外部展示**

不新增标签，不改已有标签正文。`state.diffExternal === true` 时：

- `syncDiffPanelAfterTabsChange` 直接返回。
- `runDiffCompare` 跳过「必须选中两个标签」和「至少两个标签」，用两个文本框调用 `Diff.compare(leftText, rightText, "fourSpaces")`。
- `.diff-actions` 设为 `hidden`。
- 左右下拉设为「未选择」，文本框写入 `payload.leftText` / `payload.rightText`。赋值下拉之后再写文本框，避免 change 把文本清掉。

`openDiffPanel`、对比面板「关闭」、某一侧下拉改成真实标签、以及「用当前标签」都把 `state.diffExternal` 设为 `false`，并显示 `.diff-actions`。下拉和「用当前标签」随后仍走原来的按标签加载。

状态文案：两侧都修复为「左右已修复」，只有左侧为「左侧已修复」，只有右侧为「右侧已修复」。有差异时后面加「，发现 N 处差异」，没有则加「，两侧相同」。

在 `onPluginEnter` 处理完进入动作之后，以及 `pluginReady` 变为 true 之后，调用：

```js
function showPendingMcpDiff() {
  const services = window.services;
  if (!services || typeof services.takePendingDiff !== "function") return;
  const payload = services.takePendingDiff();
  if (payload) showDotJSONDiff(payload);
}

window.showDotJSONDiff = showDotJSONDiff;

function showDotJSONDiff(payload) {
  const data = payload || {};
  state.diffExternal = true;
  state.diffSelectedPath = null;
  fillDiffTabSelects("", "");
  if (els.diffLeftText) els.diffLeftText.value = data.leftText == null ? "" : String(data.leftText);
  if (els.diffRightText) els.diffRightText.value = data.rightText == null ? "" : String(data.rightText);
  const actions = document.querySelector(".diff-actions");
  if (actions) actions.hidden = true;
  els.diffPanel.hidden = false;
  const ok = runDiffCompare({ silent: true });
  if (!ok) return;
  const repaired = data.repairedLeft && data.repairedRight
    ? "左右已修复"
    : data.repairedLeft
      ? "左侧已修复"
      : data.repairedRight
        ? "右侧已修复"
        : "";
  const count = typeof data.rowCount === "number" ? data.rowCount : 0;
  const tail = count ? "，发现 " + count + " 处差异" : "，两侧相同";
  setStatus((repaired || "对比完成") + tail, "ok");
}
```

`runDiffCompare` 在外部模式下成功后仍会 `renderDiffRows`，不要因为没选标签返回 false。

两处调用 `showPendingMcpDiff()`：`handlePluginEnter` 返回前；启动流程把 `pluginReady` 设为 true，并处理完已排队的进入动作之后。

- [ ] **Step 4: 在 `utools/preload.js` 末尾注册工具**


保留现有 `window.services`。仅当 `utools.registerTool` 存在时注册。对比计算失败继续抛出；只有打开展示失败被接住。

```js
const mcp = require("./lib/mcp-tools.js");
const { createPresenter } = require("./lib/mcp-present.js");

const presenter = createPresenter(typeof utools !== "undefined" ? utools : {});
window.services.takePendingDiff = function () {
  return presenter.take();
};

function registerPlain(name, fn) {
  if (typeof utools === "undefined" || typeof utools.registerTool !== "function") return;
  utools.registerTool(name, function (params) {
    return fn(params || {});
  });
}

registerPlain("json_format", mcp.jsonFormat);
registerPlain("json_minify", mcp.jsonMinify);
registerPlain("json_repair", mcp.jsonRepair);
registerPlain("json_to_python", mcp.jsonToPython);
registerPlain("python_to_json", mcp.pythonToJson);
registerPlain("jsonl_parse", mcp.jsonlParse);

if (typeof utools !== "undefined" && typeof utools.registerTool === "function") {
  utools.registerTool("json_diff", function (params) {
    const result = mcp.jsonDiff(params || {});
    const body = result.body;
    if (!result.show) {
      body.presented = false;
      return body;
    }
    try {
      const source = params || {};
      presenter.present({
        leftText: body.left && body.left.repaired ? body.left.text : source.left,
        rightText: body.right && body.right.repaired ? body.right.text : source.right,
        repairedLeft: !!(body.left && body.left.repaired),
        repairedRight: !!(body.right && body.right.repaired),
        rowCount: body.rows ? body.rows.length : 0,
      });
      body.presented = true;
    } catch (err) {
      body.presented = false;
      body.presentError = err && err.message ? err.message : String(err);
    }
    return body;
  });
}
```

- [ ] **Step 5: 确认纯函数测试仍然通过**

Run: `node tests/utools/run-mcp-tools.js`

Expected: 退出码 0。本任务不自动打开窗口。

---

### Task 3: 打包清单、说明和全量测试

**Files:**
- Modify: `scripts/pack-utools.js`
- Modify: `docs/utools-plugin.md`

**Interfaces:**
- Consumes: Task 2 的 `lib/mcp-tools.js` 和 `lib/mcp-present.js`
- Produces: 发行包包含这两个文件；说明里能找到 7 个工具名

- [ ] **Step 1: 把下面两项加进 `scripts/pack-utools.js` 的 `allow` 数组**

```js
"lib/mcp-tools.js",
"lib/mcp-present.js",
```

- [ ] **Step 2: 更新 `docs/utools-plugin.md`**

在目录树的 `lib/` 列表里、`tree-edit.js` 之前加上 `mcp-present.js` 和 `mcp-tools.js`。

在「契约测试」一节之前插入：

```markdown
## MCP

插件通过 uTools MCP 暴露 7 个纯文本工具：`json_format`、`json_minify`、`json_repair`、`json_to_python`、`python_to_json`、`json_diff`、`jsonl_parse`。不读不写磁盘，不改当前标签。

用户在「设置 → AI 设置 → MCP 服务」打开本地服务后，外部 Agent 才能调用。`json_diff` 的 `show` 缺省为 true，打开主界面里已有的对比面板；传 false 只返回 JSON。外部展示不选中标签，并隐藏「应用到左 / 右」。

契约测试：`node tests/utools/run-mcp-tools.js`。面板展示需在 uTools 开发者工具里手工确认。
```

- [ ] **Step 3: 跑全部契约测试**

Run:

```bash
for f in tests/utools/run-*.js; do node "$f" || exit 1; done
```

Expected: 每个文件退出码 0，命令整体退出码 0。

- [ ] **Step 4: 确认发行清单**

Run: `node scripts/pack-utools.js`

Expected: 命令退出码 0，输出的 zip 列表里同时出现 `lib/mcp-tools.js` 和 `lib/mcp-present.js`。

- [ ] **Step 5: uTools 手工确认**

用开发者工具加载 `utools/`：

1. 能发现上述 7 个工具。
2. `json_format` 传入 `{"b":1,"a":2}` 得到键排序后的 4 空格 JSON。
3. 先在主界面留一个未保存标签。`json_diff` 不传 `show`，左右分别为 `{"a": 1,}` 和 `{"a": 2, "b": 3}`：返回 `presented: true`，打开的是原来的对比面板。左右来源仍是「未选择」，左侧文本框是修复后的 JSON，差异里有 `change a` 和 `add b`，四个应用按钮不可见。原来的标签正文不变。
4. 同一对文本传 `show: false`：面板不切换到这次结果，返回 `presented: false`，且没有 `presentError`。
5. `left` 为 `{bad`：工具失败，面板不打开。
6. 工具栏「对比」仍按原来的方式使用当前标签，应用按钮重新出现。格式化和打开文件仍可用。
