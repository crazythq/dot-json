# Settings Window Resizable Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 Settings 窗口可拖动调整宽高（最小 `360×300`），首次默认 `480×420`，并由系统记住尺寸。

**Architecture:** 在 SwiftUI `Settings` 场景上启用 `.windowResizability(.contentMinSize)` 与 `.defaultSize`；内容最小尺寸仍由 `SettingsView` 的 `.frame(minWidth:minHeight:)` 表达。尺寸记忆走系统窗口恢复，不新增偏好键。主窗口 `WindowGroup` 策略保持不变。

**Tech Stack:** Swift 5.9+、SwiftUI、AppKit、Swift Testing、Swift Package Manager。

## Global Constraints

- 禁止在 `main` 上直接改代码；先建功能分支再实现。
- 目标平台为 macOS 14+，不得引入第三方依赖。
- Settings 最小尺寸必须是 `minWidth: 360`、`minHeight: 300`。
- Settings 默认尺寸必须是 `defaultSize(width: 480, height: 420)`。
- `.windowResizability(.contentMinSize)` 只允许出现在 `Settings` 场景，不得加到 `WindowGroup`。
- 不新增 `@AppStorage` / UserDefaults 键保存窗口尺寸。
- 不改变 Esc / ⌘W 关窗与 Settings 各 Section 文案/逻辑。
- 未经用户明确要求，不要 `git commit`（用户规则优先于本计划中的提交习惯）。

## File Structure

| File | Responsibility |
|------|----------------|
| `mac/Sources/DotJSON/App/DotJSONApp.swift` | Settings 场景的 defaultSize / windowResizability |
| `mac/Sources/DotJSON/Views/SettingsView.swift` | 内容最小宽高 |
| `mac/Tests/DotJSONTests/DotJSONAppTests.swift` | 主窗口约束收窄到 WindowGroup；Settings 可缩放断言 |
| `mac/Tests/DotJSONTests/FileAssociationSettingsTests.swift` | Settings 内容最小帧断言 |

---

### Task 0: 功能分支

**Files:**
- None（仅 git 分支）

**Interfaces:**
- Consumes: 当前 `main` 工作区
- Produces: 分支 `feat/settings-window-resizable`

- [ ] **Step 1: 确认在 main 且工作区干净到足以开分支**

Run:

```bash
cd /Users/tt/Documents/workspace/project/dot-json
git branch --show-current
git status -sb
```

Expected: 当前在 `main`。未跟踪的 design/plan/docs 与 `.cursor/` 可保留；不要把无关脏改动带进实现提交范围。

- [ ] **Step 2: 创建并切换功能分支**

```bash
git checkout -b feat/settings-window-resizable
```

Expected: 当前分支为 `feat/settings-window-resizable`。

---

### Task 1: Settings 场景可缩放 + 主窗口测试收窄

**Files:**
- Modify: `mac/Tests/DotJSONTests/DotJSONAppTests.swift`
- Modify: `mac/Sources/DotJSON/App/DotJSONApp.swift`
- Modify: `mac/Tests/DotJSONTests/FileAssociationSettingsTests.swift`
- Modify: `mac/Sources/DotJSON/Views/SettingsView.swift`

**Interfaces:**
- Consumes: 现有 `Settings { SettingsView() }` 场景与 `SettingsView` 的 `.frame(minWidth:minHeight:)`。
- Produces: Settings 场景带 `.defaultSize(width: 480, height: 420)` 与 `.windowResizability(.contentMinSize)`；`SettingsView` 最小帧为 `360×300`。

- [ ] **Step 1: 写入失败测试（主窗口范围收窄 + Settings 可缩放 + 最小帧）**

把 `DotJSONAppTests.appSetsDefaultWindowSizeWithoutMinimumSizeConstraints` 整段替换为：

```swift
/// 验证主窗口只设置默认尺寸，不限制用户可缩放的最小宽高。
/// Settings 场景允许 `.windowResizability(.contentMinSize)`，故断言只看 WindowGroup 段。
///
/// - Throws: 无法读取 App 源码时抛出文件读取错误。
@Test func appSetsDefaultWindowSizeWithoutMinimumSizeConstraints() throws {
    let source = try appSource()

    #expect(source.contains(".defaultSize(width: 900, height: 760)"))

    let windowGroupRange = try #require(source.range(of: "WindowGroup {"))
    let settingsRange = try #require(source.range(of: "Settings {"))
    let windowGroupSection = String(source[windowGroupRange.lowerBound..<settingsRange.lowerBound])

    #expect(!windowGroupSection.contains(".frame(minWidth:"))
    #expect(!windowGroupSection.contains("minHeight:"))
    #expect(!windowGroupSection.contains(".windowResizability(.contentMinSize)"))
}
```

在同一文件新增：

```swift
/// 验证 Settings 场景允许按内容最小尺寸缩放，并给出首次默认尺寸。
///
/// - Throws: 无法读取 App 源码时抛出文件读取错误。
@Test func settingsSceneIsResizableWithDefaultSize() throws {
    let source = try appSource()

    let settingsRange = try #require(source.range(of: "Settings {"))
    let settingsSection = String(source[settingsRange.lowerBound...])

    #expect(settingsSection.contains("SettingsView()"))
    #expect(settingsSection.contains(".defaultSize(width: 480, height: 420)"))
    #expect(settingsSection.contains(".windowResizability(.contentMinSize)"))
}
```

在 `FileAssociationSettingsTests` 的 `appExposesSettingsSceneWithFilesToggle` 末尾追加：

```swift
#expect(settingsSource.contains(".frame(minWidth: 360, minHeight: 300)"))
#expect(!settingsSource.contains(".frame(minWidth: 420, minHeight: 360)"))
```

- [ ] **Step 2: 运行测试并确认失败**

在 `mac/` 目录执行：

```bash
cd /Users/tt/Documents/workspace/project/dot-json/mac
swift test --filter DotJSONAppTests/settingsSceneIsResizableWithDefaultSize
swift test --filter FileAssociationSettingsTests/appExposesSettingsSceneWithFilesToggle
```

Expected:
- `settingsSceneIsResizableWithDefaultSize` FAIL（缺少 Settings 的 defaultSize / windowResizability）
- `appExposesSettingsSceneWithFilesToggle` FAIL（仍是 `420/360`，没有 `360/300`）

- [ ] **Step 3: 实现 Settings 场景与内容最小帧**

在 `DotJSONApp.swift` 中，把：

```swift
Settings {
    SettingsView()
}
```

改为：

```swift
Settings {
    SettingsView()
}
.defaultSize(width: 480, height: 420)
.windowResizability(.contentMinSize)
```

保留紧随其后的 `.onChange(of: NSApplication.shared.keyWindow?.isKeyWindow ?? false)` 不动。

在 `SettingsView.swift` 中，把：

```swift
.frame(minWidth: 420, minHeight: 360)
```

改为：

```swift
.frame(minWidth: 360, minHeight: 300)
```

- [ ] **Step 4: 运行相关测试确认通过**

```bash
cd /Users/tt/Documents/workspace/project/dot-json/mac
swift test --filter DotJSONAppTests
swift test --filter FileAssociationSettingsTests
swift test --filter GeneralEditorSettingsTests
swift test --filter UpdateSettingsCommandsTests
```

Expected: 全部 PASS。

- [ ] **Step 5: 跑完整 mac 测试套件**

```bash
cd /Users/tt/Documents/workspace/project/dot-json/mac
swift test
```

Expected: 全部 PASS。

- [ ] **Step 6: 提交（仅当用户明确要求时）**

若用户要求提交，再执行：

```bash
git add \
  mac/Sources/DotJSON/App/DotJSONApp.swift \
  mac/Sources/DotJSON/Views/SettingsView.swift \
  mac/Tests/DotJSONTests/DotJSONAppTests.swift \
  mac/Tests/DotJSONTests/FileAssociationSettingsTests.swift
git commit -m "$(cat <<'EOF'
feat(mac): make Settings window resizable with remembered size

EOF
)"
```

不要把 `docs/specs` / `docs/superpowers/specs` 一并塞进这次提交，除非用户点名要求。

---

## Spec Coverage Checklist

| Spec 要求 | 对应任务 |
|-----------|----------|
| Settings `.windowResizability(.contentMinSize)` | Task 1 Step 3 |
| Settings `.defaultSize(480×420)` | Task 1 Step 3 |
| 内容最小帧 `360×300` | Task 1 Step 3 |
| 系统记住尺寸、无自建偏好键 | Global Constraints + 不新增 storage |
| 主窗口测试只约束 WindowGroup | Task 1 Step 1 |
| Settings 源码断言 | Task 1 Step 1 |
| Esc/⌘W 与 Section 不动 | Global Constraints + 不改相关代码 |
| 完整 mac 测试 | Task 1 Step 5 |
