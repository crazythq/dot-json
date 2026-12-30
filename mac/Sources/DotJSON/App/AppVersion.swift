/// 版本号唯一源。发布时只改这里：
/// - `build-app.sh` 会把 `number` / `build` 注入 app bundle 的 Info.plist；
/// - CLI（`dotjson --version`）直接读取 `number`。
enum AppVersion {
    /// 语义版本，例如 `1.1.8`。
    static let number = "1.1.8"
    /// `CFBundleVersion`，递增的构建序号。
    static let build = "118"
}
