import Foundation

/// 不依赖界面的 JSON 校验、格式化与压缩能力。
public enum JSONFormatter {
    /// 可用的格式化缩进方式。
    public enum Indent: Sendable, Equatable, CaseIterable {
        case twoSpaces
        case fourSpaces
        case tab

        /// 面向用户的缩进名称。
        public var label: String {
            switch self {
            case .twoSpaces: return "2 spaces"
            case .fourSpaces: return "4 spaces"
            case .tab: return "Tab"
            }
        }

        /// 实际写入每一级的缩进字符串。
        public var rawValue: String {
            switch self {
            case .twoSpaces: return "  "
            case .fourSpaces: return "    "
            case .tab: return "\t"
            }
        }
    }

    /// 生成可读 JSON，对象键保持原文顺序。
    ///
    /// - Parameters:
    ///   - json: 输入 JSON 文本。
    ///   - indent: 每级缩进方式。
    /// - Returns: 格式化后的 JSON。
    /// - Throws: 输入不是合法 JSON 时抛出 Foundation 解析错误。
    public static func format(_ json: String, indent: Indent = .fourSpaces) throws -> String {
        if (try? validate(json)) != nil {
            return try formatSingle(json, indent: indent)
        }
        if let lines = independentJSONLines(json) {
            return try lines.map { try formatSingle($0, indent: indent) }.joined(separator: "\n")
        }
        return try formatSingle(json, indent: indent)
    }

    /// 格式化单个 JSON 值。
    private static func formatSingle(_ json: String, indent: Indent) throws -> String {
        _ = try validate(json)
        return JSONParser.renderPretty(try JSONParser.parse(json), indent: indent.rawValue)
    }

    /// 将已解析树格式化为可读 JSON（与 `format(_:indent:)` 使用相同缩进规则）。
    public static func format(_ node: JSONNode, indent: Indent = .fourSpaces) throws -> String {
        JSONParser.renderPretty(node, indent: indent.rawValue)
    }

    /// 生成单行 JSON，对象键保持原文顺序。
    ///
    /// - Parameter json: 输入 JSON 文本。
    /// - Returns: 压缩后的 JSON。
    /// - Throws: 输入不是合法 JSON 时抛出 Foundation 解析错误。
    public static func minify(_ json: String) throws -> String {
        if (try? validate(json)) != nil {
            return try minifySingle(json)
        }
        if let lines = independentJSONLines(json) {
            return try lines.map { try minifySingle($0) }.joined(separator: "\n")
        }
        return try minifySingle(json)
    }

    /// 压缩单个 JSON 值。
    private static func minifySingle(_ json: String) throws -> String {
        _ = try validate(json)
        return JSONParser.serialize(try JSONParser.parse(json))
    }

    /// 每一非空行都是 JSON 时返回这些行；否则返回 nil。
    private static func independentJSONLines(_ json: String) -> [String]? {
        let lines = json
            .split(separator: "\n", omittingEmptySubsequences: false)
            .map { $0.trimmingCharacters(in: .whitespaces) }
            .filter { !$0.isEmpty }
        guard lines.count >= 2, lines.allSatisfy({ (try? validate($0)) != nil }) else {
            return nil
        }
        return lines
    }

    /// 校验 JSON 并返回原始 UTF-8 数据。
    ///
    /// - Parameter json: 待校验文本。
    /// - Returns: 输入对应的 UTF-8 数据。
    /// - Throws: 编码或 JSON 语法无效时抛出错误。
    public static func validate(_ json: String) throws -> Data {
        if let byteOffset = StrictJSONSyntax.trailingCommaByteOffset(in: json) {
            throw NSError(
                domain: "DotJSONCore",
                code: 2,
                userInfo: [
                    NSLocalizedDescriptionKey: "Trailing commas are not valid JSON.",
                    "NSJSONSerializationErrorIndex": byteOffset,
                ]
            )
        }

        guard let data = json.data(using: .utf8) else {
            throw NSError(
                domain: "DotJSONCore",
                code: 1,
                userInfo: [NSLocalizedDescriptionKey: "Invalid UTF-8 encoding."]
            )
        }
        _ = try JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])
        return data
    }
}
