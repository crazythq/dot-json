# DotJSON 修复 backlog

由 2026-12-29 全库审查产出。每条含触发场景与最小修法。
当前版本修复的条目见 git 历史；下面这些排到 v1.1.9。

## 数据丢失（最高优先）

### 1. ⌘Q 与关窗口不提示未保存
- 位置：`mac/Sources/DotJSON/App/AppDelegate.swift`、`DotJSONApp.swift`、`WorkspaceViewModel.swift:583`
- 场景：改文件后按 ⌘Q，应用直接退出，零提示。关标签有确认弹窗，退出路径没有。
- 修法：实现 `applicationShouldTerminate`，遍历 `WorkspaceViewModel.shared?.tabs`，对 `needsCloseConfirmation` 为真的标签复用 `presentCloseConfirmation` 的 `NSAlert`；取消返回 `.terminateCancel`。已复现。

### 2. 会话恢复只认路径，未命名标签与未保存正文丢失
- 位置：`WorkspaceViewModel.swift:583-593`（写）、`:596-638`（读，过滤在 613-614）
- 场景：新建标签粘大段 JSON → 崩溃/⌘Q → 重启后标签消失；有路径的标签也恢复到磁盘旧版本。
- 修法：`SessionSnapshot` 增加正文（key 用路径或 `untitled-N`），恢复时用 `applyExternalContent`；至少删掉 `?? ""` 伪快照。已复现。

### 3. ⌘S 在未命名标签上是静默 no-op
- 位置：`WorkspaceViewModel.swift:537`
- 场景：新标签粘贴 → 改几处 → 连按 ⌘S 以为已保存 → 退出全丢。
- 修法：无 `fileURL` 时回落到 `saveActiveDocumentAs()`。已复现。

### 4. 保存前不校验磁盘外部改动，静默覆盖
- 位置：`EditorViewModel.swift:382-385`（`save(to:)`）
- 场景：`git checkout` 或另一编辑器改了 `foo.json` → 按 ⌘S → 新内容被内存旧内容覆盖。符号链接与真实路径各开一个标签可互相覆盖。
- 修法：保存前读一次磁盘，与 `savedText` 不符就抛"文件已被外部修改"，走现有错误条。已复现。

### 5. Diff「应用到文件」覆盖同文件标签的未保存编辑
- 位置：`DiffViewModel.swift:362-367` → `EditorViewModel.swift:410-413`（`applyExternalContent` 就是 `rawText = text`）
- 场景：标签有未保存编辑 → 打开对比 → 把同文件拖进某侧 → 点应用 → 手改内容被整段替换。
- 修法：`.file` 分支加前置条件，目标标签 `isModified` 且不等于该侧快照时不同步或先确认。已复现（读代码）。

### 6. Replace All 绕过撤销
- 位置：`EditorFindBarController.swift:463-488` 对比 `439-461`
- 场景：全文替换后 ⌘Z 无法还原这次替换。
- 修法：`replaceAll` 也包进 `shouldChangeText(in: fullRange, replacementString:)`。已复现（读代码）。

## 正确性

### 7. CRLF 的 JSON 在 mac 端完全打不开
- 位置：`JSONParser.swift:343-348`（`skipWhitespace`）
- 场景：`{\r\n"a":1\r\n}` 走自研 reader 抛 `invalidJSON(byteOffset:1)`，而 `validate` 经 Foundation 返回 valid；uTools 端正常。Windows/Excel/CI 产物大量 CRLF。
- 修法：`skipWhitespace` 判 `text[index].isNewline`。已在 core 层复现。

### 8. 大对象解析 O(n²)
- 位置：`JSONParser.swift:197-201`
- 场景：实测 25000 唯一键 16.5s、50000 键 65s（debug，0.5MB 输入）。
- 修法：解析对象时维护 `[String: Int]` 查重字典替代 `firstIndex`。

### 9. 行级 Diff 稠密矩阵 O(n·m) 内存
- 位置：`JSONDiff.swift:269-283`
- 场景：门槛按字节（2MB），紧凑数组每元素一行，10 万行即 `(n+1)²` Int ≈ 80GB。
- 修法：`compare` 里增加"行数超阈值即 `.skipped`"。实测 4000 行 2.4s（debug），增长率 4 倍/倍增。

### 10. uTools 深嵌套 10KB 栈溢出
- 位置：`main.js:1229` + `json-core.js:60-80,674-708`
- 场景：深度 5000（10001 字节）即 `Maximum call stack size exceeded`，`refreshTree` 未包 try，树面板失灵。
- 修法：`refreshTree` 包 try 走解析失败路径；`buildTree` 改显式栈 + 深度上限。已实测。

### 11. 查找条监视器泄漏 + 约束冲突
- 位置：`EditorFindBarController.swift:268,275`（无 deinit/removeMonitor）；`:65-79` + `EditorFindBarMetrics.swift:6`
- 场景：重建编辑器即泄漏一个 app 级键盘监视；窗口 < ~960pt 时 450pt 固定宽与面板上限两条 required 约束打架。
- 修法：存 token 并在 `deinit` 移除（对照 `SettingsView.swift:229/240`）；`widthConstraint.priority = .defaultHigh`。已确认。

## 结构（与测试改造绑定）

### 12. 拆分 `utools/app/main.js`（3247 行）
- 依赖：先完成源码字符串断言的替换（`utools/tests/run-editor-find-regex-replace.js` 等用 `extract()` 抠函数体）。
- 拆出：查找/替换引擎、对比面板 UI、文件 IO/最近文件、JSONL 浏览、树渲染，以 `{els, state}` 为入参。
