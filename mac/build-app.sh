#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

SWIFT_BUILD_ARGS=()
while [[ $# -gt 0 ]]; do
    case "$1" in
        -c)
            if [[ $# -lt 2 ]]; then
                echo "usage: $0 [-c debug|release]" >&2
                exit 2
            fi
            SWIFT_BUILD_ARGS=(-c "$2")
            shift 2
            ;;
        *)
            echo "unknown argument: $1" >&2
            echo "usage: $0 [-c debug|release]" >&2
            exit 2
            ;;
    esac
done

# 由 SwiftPM 返回真实输出目录，避免把 CPU 架构和构建目录硬编码在脚本中。
# macOS 自带的 bash 3.2 在 set -u 下展开空数组会报 unbound variable，故用 + 形式。
swift build ${SWIFT_BUILD_ARGS[@]+"${SWIFT_BUILD_ARGS[@]}"}
BUILD_DIR="$(swift build ${SWIFT_BUILD_ARGS[@]+"${SWIFT_BUILD_ARGS[@]}"} --show-bin-path)"
APP_DIR="$BUILD_DIR/DotJSON.app"
BINARY="$BUILD_DIR/DotJSON"
BUNDLE="$BUILD_DIR/DotJSON_DotJSON.bundle"
INFO_PLIST="Info.plist"
ICNS="Sources/DotJSON/Resources/AppIcon.icns"

# 每次都重建 bundle，防止旧资源或旧 Info.plist 留在产物中。
rm -rf "$APP_DIR"
mkdir -p "$APP_DIR/Contents/MacOS"
mkdir -p "$APP_DIR/Contents/Resources"

# 复制可执行文件、图标和 SwiftPM 资源 bundle。
cp "$BINARY" "$APP_DIR/Contents/MacOS/DotJSON"
chmod +x "$APP_DIR/Contents/MacOS/DotJSON"
cp "$ICNS" "$APP_DIR/Contents/Resources/AppIcon.icns"
if [[ -d "$BUNDLE" ]]; then
    cp -R "$BUNDLE" "$APP_DIR/Contents/Resources/"
else
    echo "error: missing SwiftPM resource bundle at $BUNDLE" >&2
    exit 1
fi
test -d "$APP_DIR/Contents/Resources/DotJSON_DotJSON.bundle"
cp "$INFO_PLIST" "$APP_DIR/Contents/Info.plist"

# 版本号唯一源是 Sources/DotJSON/App/AppVersion.swift，构建时注入 bundle 的 Info.plist。
APP_VERSION="$(sed -n 's/.*static let number = "\([^"]*\)".*/\1/p' Sources/DotJSON/App/AppVersion.swift | head -1)"
APP_BUILD="$(sed -n 's/.*static let build = "\([^"]*\)".*/\1/p' Sources/DotJSON/App/AppVersion.swift | head -1)"
if [[ -z "$APP_VERSION" || -z "$APP_BUILD" ]]; then
    echo "error: cannot read version from Sources/DotJSON/App/AppVersion.swift" >&2
    exit 1
fi
plutil -replace CFBundleShortVersionString -string "$APP_VERSION" "$APP_DIR/Contents/Info.plist"
plutil -replace CFBundleVersion -string "$APP_BUILD" "$APP_DIR/Contents/Info.plist"

# 本地 ad-hoc 签名保证 Finder 可以稳定启动手工组装的 app bundle。
codesign --force --deep --sign - "$APP_DIR"

echo "✅ App bundle created at $APP_DIR"
echo "   open $APP_DIR"
