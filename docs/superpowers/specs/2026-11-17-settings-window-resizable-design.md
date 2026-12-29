# 设置窗口可调宽高设计

## 目标

让 macOS 客户端的 Settings 窗口支持用户拖动调整宽高，并记住上次尺寸；同时把内容最小尺寸定为 `360 × 300`。

## 范围

- 在 `DotJSONApp` 的 `Settings` 场景上启用 `.windowResizability(.contentMinSize)`。
- 为 Settings 场景设置 `.defaultSize(width: 480, height: 420)`，作为首次打开时的默认尺寸。
- 将 `SettingsView` 的 `.frame(minWidth:minHeight:)` 从 `420 × 360` 改为 `360 × 300`。
- 尺寸记忆依赖系统窗口恢复，不新增偏好键或 `@AppStorage`。
- 用源码级测试覆盖 Settings 场景的 resizability / defaultSize，以及内容最小帧；主窗口测试改为只约束 `WindowGroup`，避免 Settings 上的 `contentMinSize` 误伤主窗口断言。

## 非目标

- 不自建 Preferences 窗口，继续使用 SwiftUI `Settings` 场景。
- 不用 AppKit 按标题/identifier 扫描并改写 Settings `styleMask`。
- 不改变 Esc / ⌘W 关窗、General / Editor / Files 各 Section 内容。
- 不改变主编辑窗口的默认尺寸与缩放策略。

## 实现边界

- 场景级缩放策略只写在 `Settings { … }` 上，不写在 `WindowGroup`。
- 内容最小尺寸只由 `SettingsView` 的 frame 约束表达，与 `.contentMinSize` 配合。
- SwiftUI Settings 即使声明 `.contentMinSize`，底层 `NSWindow` 仍可能缺少 `.resizable`；在 Settings 宿主视图挂载时用 AppKit `styleMask.insert(.resizable)` 补上。
- 关窗与文件关联逻辑保持现有实现。

## 验证

- 更新或新增 Settings 相关源码断言：`windowResizability(.contentMinSize)`、`defaultSize(width: 480, height: 420)`、`minWidth: 360`、`minHeight: 300`。
- 主窗口相关测试继续禁止 `WindowGroup` 使用 `.windowResizability(.contentMinSize)` 与内容最小帧限制。
- 运行 mac 目标测试套件，确认既有 Settings / Commands / App 测试通过。
