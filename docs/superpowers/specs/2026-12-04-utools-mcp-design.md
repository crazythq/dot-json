# DotJSON uTools MCP

## 目标

让外部 AI Agent 通过 uTools 内置 MCP 调用 DotJSON 的文本能力：格式化、压缩、修复、JSON 与 Python 字面量互转、结构化对比、JSONL 逐行解析。

用户在 uTools「设置 → AI 设置 → MCP 服务」打开本地服务后，Claude Code、Codex 等客户端可以发现并调用这些工具。工具在本机执行。对比复用主界面里已有的对比面板给用户看。

官方依据：

- [MCP 集成](https://www.u-tools.cn/docs/development/mcp.html)
- [plugin.json `tools`](https://www.u-tools.cn/docs/development/plugin-json.html)
- [`utools.registerTool`](https://www.u-tools.cn/docs/api-reference/ai.html)
- [`utools.redirect`](https://www.u-tools.cn/docs/api-reference/redirect.html)

## 非目标

- 读、写磁盘上的 JSON / JSONL 文件
- 读取或修改插件里当前打开的标签
- 把差异应用到左侧或右侧
- 左右全文逐行高亮
- 在 Claude、Codex 的对话窗口里绘制 DotJSON 的页面
- 读取界面里保存的默认缩进
- JSONL 的上一条 / 下一条浏览、编辑、保存
- 另做一套对比页面或独立窗口

## 已定决策

- 一项能力一个工具，共 7 个。Python 互转拆成两个工具。
- 每段文本 UTF-8 上限 2,000,000 字节。超出则整次失败，不截断，不返回半份结果。对比的左右两侧各自计算。
- 对比前左右两侧各自自动修复。修不好则整次失败。
- `json_diff` 的 `show` 缺省为 `true`。Agent 传 `false` 时只返回 JSON，不弹窗。
- 展示由 Agent 调用 `json_diff` 触发。能看见的是主界面已有的对比面板。Agent 不能改面板布局。
- 缩进缺省 `fourSpaces`（4 个空格）。不读 `dotjson.defaultIndent`。
- 实现放在新分支 `feat/utools-mcp`，不在 `main` 上改。

## 架构

新增纯计算模块 `utools/lib/mcp-tools.js`。它 `require` 现有的 `json-core.js`、`python-literal.js`、`json-diff.js`、`jsonl.js`，导出与工具对应的函数。函数只接收参数对象，返回普通对象。模块内不使用 `utools`、文件系统、DOM，也不读取已打开标签。

参数校验、体积限制、缩进校验、`show` 校验、修复和结果整形都在这个模块里，以便 Node 测试覆盖。

`preload.js` 在脚本加载时调用 `utools.registerTool`，不放进 `onPluginEnter`。MCP 调用时主窗口可能没打开，注册必须在 preload 启动时完成。preload 把参数交给纯函数。除 `json_diff` 外，把函数返回值原样交给 uTools。

`json_diff` 的纯函数返回 `{ show, body }`。`body` 是交给 Agent 的对比结果，此时还没有 `presented`。preload 按 `show` 决定是否打开主界面里的对比面板，再写入 `presented` 或 `presentError`。

`index.html` 不加载 `mcp-tools.js`，也不新增页面。对比仍用 `#diff-panel`。

打包清单 `scripts/pack-utools.js` 的 `allow` 加入本功能的运行文件。

## 工具契约

描述用中文。`plugin.json` 的工具名与 `registerTool` 的名字一致。成功时返回下面的对象，不包 `ok`。

| 工具 | 纯函数 | 入参 | 成功时返回 |
|---|---|---|---|
| `json_format` | `jsonFormat` | `text` 必填；`indent` 可选 | 格式化后的文本 |
| `json_minify` | `jsonMinify` | `text` 必填 | 压缩后的文本 |
| `json_repair` | `jsonRepair` | `text` 必填 | 修复后的文本 |
| `json_to_python` | `jsonToPython` | `text` 必填；`indent` 可选 | Python 字面量 |
| `python_to_json` | `pythonToJson` | `text` 必填；`indent` 可选 | 排版后的 JSON 文本 |
| `json_diff` | `jsonDiff` | `left`、`right` 必填；`show` 可选 | 见下文。纯函数返回 `{ show, body }`，preload 把 `body` 交给 Agent |
| `jsonl_parse` | `jsonlParse` | `text` 必填 | `{ "lines": [ ... ] }` |

`indent` 只允许 `twoSpaces`、`fourSpaces`、`tab`。未传时用 `fourSpaces`。传入其他值时抛错，不交给底层 `format`（底层会把未知缩进悄悄当成 4 个空格）。

行为沿用现有库：

- 格式化保持原文键顺序。
- 压缩是紧凑 JSON。
- 修复：原文已是合法 JSON 时原样返回；否则返回修复器产生的文本，不再排版。
- 转 Python：合法 JSON 直接转；解析失败时先修复再转。
- 转 JSON：结果是排过版的 JSON。标准 JSON 直接排版；Python 字面量先修复再排版。

### 对比

先检查左右都是字符串且各自不超过 2,000,000 字节，再修复。先处理左侧，左侧失败时不再修复右侧。

某一侧 `JSON.parse` 成功时，`repaired` 为 `false`，对象里不放 `text`。解析失败时调用现有 `repair`。修复仍失败则抛错，消息以 `left: ` 或 `right: ` 开头，后面是库的原文。修复成功时，`repaired` 为 `true`，`text` 是修复后的值再按 4 个空格排版的文本。比较使用修复后的值，所以空格、键顺序、尾逗号不会单独成为差异。

`body` 的形状：

```json
{
  "left": { "repaired": true, "text": "{\n    \"a\": 1\n}" },
  "right": { "repaired": false },
  "rows": [
    { "kind": "change", "path": "a", "leftValue": 1, "rightValue": 2 },
    { "kind": "add", "path": "b", "leftValue": null, "rightValue": 3 }
  ]
}
```

`rows` 里每一项只有 `kind`、`path`、`leftValue`、`rightValue`。`kind` 为 `add`、`remove` 或 `change`。某一侧没有该值时，对应字段为 `null`，键仍然存在。`path` 用点号连接，数组下标也是一段，例如 `users.0.name`。无差异时 `rows` 为 `[]`。不返回 `pathParts`、整棵树、美化后的两侧全文、行级 diff。

纯函数同时返回 `show`：未传为 `true`，传入 `false` 为 `false`。

### JSONL

调用现有 `DotJSONL.parse`。纯空白行不是记录，不出现在结果里。每一项为：

```json
{ "index": 0, "isValid": true, "value": { "a": 1 }, "error": null }
```

`index` 是原文物理行号，从 0 开始，含被跳过的空白行所占行号。非法行 `isValid` 为 `false`，`value` 为 `null`，`error` 为 `JSON.parse` 的错误信息。不回传该行原文。整段都是空白时返回 `{ "lines": [] }`，调用成功。

## 失败

参数不合法、文本超限、内容处理失败时，纯函数抛出 `Error`。preload 不吞掉这些异常。uTools 将其作为工具调用失败交给 Agent。

适配层错误用中文，并带字段名：

| 条件 | 消息 |
|---|---|
| `text` / `left` / `right` 不是字符串 | `text 必须是字符串`（字段名相应替换） |
| UTF-8 超过 2000000 字节 | `text 超过 2000000 字节`（字段名相应替换） |
| `indent` 不是三个允许值 | `indent 只能是 twoSpaces、fourSpaces 或 tab` |
| `show` 有值但不是布尔 | `show 必须是布尔值` |

格式化、压缩、修复、互转的解析和修复错误沿用库里的原文。这些失败都不弹窗。

JSONL 某一行不合法时工具成功，错误只写在该行的 `error` 里。

## 展示

只有 `json_diff` 会打开对比面板，而且只在纯函数成功返回之后。`show` 为 `false` 时不打开，Agent 收到的对象含 `"presented": false`，没有 `presentError`。

`show` 为 `true` 时，preload 把待展示内容交给主界面：

- 页面已经加载并挂上 `window.showDotJSONDiff` 时，直接调用它，再用 `utools.showMainWindow()` 把 uTools 主窗口带到前面。
- 页面还没有这个函数时，先把内容记在内存里，再 `utools.redirect("dotjson")` 打开本插件。关键词进入不会把指令文本写进标签。页面进入后调用 `window.services.takePendingDiff()`，取到内容就展示。
- `redirect` 不存在或返回 false 时抛错。对比结果仍返回，`"presented": false`，`presentError` 为错误消息。打开成功则 `"presented": true`，没有 `presentError`。

交给面板的左右文本：这一侧 `repaired` 为真时用 `text`，否则用调用方传入的原文。不新增标签，不修改已有标签的正文。

Agent 看到的成功对象在 `body` 上多了 `presented`。纯函数不写这两个字段。

## 对比面板

复用 `index.html` 里的 `#diff-panel`，沿用现有的路径、类型、左值、右值和颜色。

外部展示时：

- 左右来源都保持「未选择」。
- 两个文本框写入上面的比较文本。现有 `Diff.compare` 会再把文本框写成排版结果。
- 跳过「必须选中两个标签」的限制。
- 隐藏「应用到左 / 右 / 全部到左 / 全部到右」。避免这次展示写回标签。
- 状态栏在有修复时写明「左侧已修复」或「右侧已修复」，两侧都修了就写「左右已修复」，并带上差异条数。
- 标签列表变化时不清空这两个文本框。

用户改某一侧的来源下拉、点「用当前标签」，或点工具栏「对比」时，退出外部展示，四个应用按钮恢复，随后走原来的标签对比。点对比面板的「关闭」也退出外部展示。

Claude、Codex 的对话里仍然只收到 JSON。

## 文件

| 文件 | 职责 |
|---|---|
| `utools/lib/mcp-tools.js` | 校验、体积限制、调用现有库、整形结果 |
| `utools/lib/mcp-present.js` | 记住待展示的左右文本，打开主界面或调用已加载的面板 |
| `utools/app/main.js` | 外部展示：填入现有对比面板，不改标签，藏起应用按钮 |
| `utools/preload.js` | 加载时注册 7 个工具；只为对比处理展示 |
| `utools/plugin.json` | `tools` 声明 |
| `scripts/pack-utools.js` | `allow` 加入 `lib/mcp-tools.js` 和 `lib/mcp-present.js` |
| `tests/utools/run-mcp-tools.js` | 纯函数契约测试 |
| `docs/utools-plugin.md` | 增加 MCP 说明 |

## 测试

`node tests/utools/run-mcp-tools.js` 不启动 uTools，不开窗口。覆盖：

- 格式化的 2 空格、缺省 4 空格、Tab；非法 `indent`；非法 JSON；空文本；超过 2000000 字节
- 压缩
- 修复：合法 JSON 原样返回；尾逗号能修好；修不好就抛错
- 互转：合法 JSON 转 Python；Python 字面量转成排过版的 JSON
- 对比：无差异；增、删、改和 `null`；尾逗号一侧 `repaired: true` 并带回 4 空格文本；合法一侧没有 `text`；左侧修不好时消息以 `left: ` 开头；左右分别超限；`show` 缺省 `true`、`false` 保持、非布尔抛错
- JSONL：空白行跳过；`index` 为物理行号；非法行失败信息非空且整次成功

面板展示、`presented`、`registerTool` 不进自动测试。uTools 开发者工具里手工确认：能发现 7 个工具；`show` 不为 `false` 时打开主界面里的现有对比面板，且不改已有标签；`show` 为 `false` 时不打开；超限和修不好时不打开，Agent 收到失败。

现有 `for f in tests/utools/run-*.js; do node "$f" || exit 1; done` 必须仍然退出码 0。

## 实现分支

从当前所在分支新建 `feat/utools-mcp`。不在 `main` 上改。工作区里与本功能无关的未提交文件不要放进这个功能的提交。未经明确要求不执行 `git commit`。
