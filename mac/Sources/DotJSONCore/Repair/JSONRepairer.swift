import Foundation

/// 对常见 AI/Python JSON 文本执行确定性、保守修复。
public enum JSONRepairer {
    /// 修复过程中可被 CLI 稳定映射的错误。
    public struct RepairError: Error, LocalizedError, Sendable, Equatable {
        /// 错误分类；调用方不应依赖自然语言文案判断类型。
        public enum Kind: String, Sendable {
            case ambiguousCandidate
            case unsupportedSyntax
            case invalidResult
        }

        public let kind: Kind
        public let message: String
        public let byteOffset: Int?

        /// 面向用户的错误说明。
        public var errorDescription: String? { message }

        /// 创建结构化修复错误。
        ///
        /// - Parameters:
        ///   - kind: 稳定错误分类。
        ///   - message: 面向用户的错误说明。
        ///   - byteOffset: 原输入中的 UTF-8 字节偏移；无法定位时为 `nil`。
        public init(kind: Kind, message: String, byteOffset: Int? = nil) {
            self.kind = kind
            self.message = message
            self.byteOffset = byteOffset
        }
    }

    /// 把可确定修复的输入转换为标准 JSON。
    ///
    /// 合法 JSON 原样返回。整段 `{键=值}` 或同类数组先按键值规则修复；
    /// 多段顶层值各占一行。都不匹配时，再抽取唯一候选并做 Python 字面量修复。
    ///
    /// - Parameter input: 标准 JSON、`{键=值}`、Python `dict/list` 或单块 AI 包装文本。
    /// - Returns: 修复后的 JSON；合法输入原样返回。多段时用换行连接。
    /// - Throws: 输入含多个候选、使用不支持语法或修复后仍无效时抛出 `RepairError`。
    public static func repair(_ input: String) throws(RepairError) -> String {
        // 合法 JSON 必须走零修改快路径，避免 repair 意外承担格式化职责。
        if (try? JSONFormatter.validate(input)) != nil {
            return input
        }

        if let equalsRepaired = try KeyValueLiteralRepairer.repair(input) {
            return equalsRepaired
        }

        let candidate = try JSONCandidateExtractor.extractUnique(from: input)
        if let equalsRepaired = try KeyValueLiteralRepairer.repair(candidate.text) {
            return equalsRepaired
        }
        let repaired = try PythonLiteralRepairer.repair(candidate.text)
        guard (try? JSONFormatter.validate(repaired)) != nil else {
            throw RepairError(
                kind: .invalidResult,
                message: "Input cannot be repaired without guessing.",
                byteOffset: candidate.originalUTF8Offset
            )
        }
        return repaired
    }
}
