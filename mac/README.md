# DotJSON macOS

DotJSON 的原生 macOS 14+ 客户端，使用 SwiftUI、AppKit 和 Swift Package Manager，零第三方依赖。

同一 Swift Package 还提供零依赖的 `dotjson` CLI；GUI 与 CLI 共同依赖
`DotJSONCore`，解析、格式化和压缩行为保持一致。

## MVP 功能

- 双面板文本编辑与 JSON 树浏览
- 格式化、压缩、2/4 空格或 Tab 实时缩进
- 标准粘贴自动格式化、复制和清空
- 打开、保存、另存为，以及格式化/压缩导出
- Finder/Dock 文件打开、窗口拖放和 `.json` 文件关联
- 精确错误行号、红色行号标记和悬停错误说明
- 树右键菜单：Copy Key / Copy Value（字符串自动去引号）/ Copy JSON Path
- 树双击展开/收起节点
- 左侧 ⌘F 原生查找栏（NSTextView usesFindBar）
- 右侧 ⌘F 内嵌搜索框（焦点感知，仅树面板聚焦时拦截）
- 搜索 200ms 防抖，Enter 切换下一个命中
- 搜索高亮 + 自动展开命中祖先链，不改变用户已有展开/收起状态

多标签、持久历史属于 V1；JSONL 导航属于 V2 规划中。JSON Diff（路径级对比与合并）已在 V2 提供：菜单「文件对比」与标签页右键「与此对比」。

### JSON Diff 测试（需在 macOS 上运行）

```bash
cd mac
swift test --filter JSONDiffTests
swift test --filter DotJSONCoreTests
```

## 开发与测试

```bash
cd mac
swift test
swift build --product DotJSON
```

## CLI

```bash
swift build --product DotJSON
BIN_DIR="$(swift build --show-bin-path)"
mkdir -p ~/.local/bin
# 必须链接到另一个目录：macOS 默认文件系统大小写不敏感，同目录下的 dotjson 会覆盖 DotJSON。
ln -sf "$BIN_DIR/DotJSON" ~/.local/bin/dotjson
~/.local/bin/dotjson --help
```

CLI 支持 `format`、`minify`、`validate` 和保守型 `repair`：

```bash
cat model-output.txt | "$BIN_DIR/dotjson" repair
"$BIN_DIR/dotjson" format data.json --indent 2
"$BIN_DIR/dotjson" validate data.json --quiet
"$BIN_DIR/dotjson" repair data.json --write
```

省略 `FILE` 或传入 `-` 时读取 stdin。默认结果只写 stdout；只有显式传入
`--write` 才会原地修改文件。Agent 可加入 `--json-errors` 获取结构化错误。

## 构建本地 App

```bash
cd mac
./build-app.sh          # debug（默认）
./build-app.sh -c release   # 与 CI Release 相同配置
open "$(swift build --show-bin-path)/DotJSON.app"
```

脚本会生成并 ad-hoc 签名 `DotJSON.app`。本地验证时，可在应用中打开 `.json` 文件，或把文件拖入窗口；构建产物不会进入 Git。

### 验证 Release 包（模拟安装到「应用程序」）

```bash
cd mac
./build-app.sh -c release
BUILD_DIR="$(swift build -c release --show-bin-path)"
ditto -c -k --keepParent "$BUILD_DIR/DotJSON.app" /tmp/DotJSON-test.zip
rm -rf /tmp/DotJSON-verify.app
ditto -xk /tmp/DotJSON-test.zip /tmp
mv /tmp/DotJSON.app /tmp/DotJSON-verify.app
open /tmp/DotJSON-verify.app
# 或：cp -R /tmp/DotJSON-verify.app /Applications/DotJSON.app 后从 Finder 打开
```

应用应正常启动，不出现 `could not load resource bundle` 崩溃；标签页右键菜单与工具栏「转换」菜单应显示本地化文案。

正式发布流程见仓库根目录 [docs/RELEASE.md](../docs/RELEASE.md)。
