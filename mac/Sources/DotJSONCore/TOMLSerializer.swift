import Foundation

/// Serialize `JSONNode` to TOML without third-party dependencies.
///
/// - Top-level arrays are rejected (callers treat as conversion failure).
/// - JSON `null` becomes an empty string `""`.
/// - Object key order is preserved in each table.
public enum TOMLSerializer {
    public enum SerializeError: Error, LocalizedError, Equatable, Sendable {
        case topLevelArray
        case unsupported

        public var errorDescription: String? {
            switch self {
            case .topLevelArray:
                return "TOML conversion failed: top-level array is not supported."
            case .unsupported:
                return "Conversion to TOML failed."
            }
        }
    }

    public static func serialize(_ node: JSONNode) throws -> String {
        switch node {
        case .array:
            throw SerializeError.topLevelArray
        case .object(let pairs):
            return emitTable(pairs, path: [])
        default:
            // Bare root scalar → assign to a synthetic key? Reject as unsupported.
            throw SerializeError.unsupported
        }
    }

    /// Emit a table body. Nested objects become `[path]` / `[[path]]` sections.
    private static func emitTable(
        _ pairs: [(key: String, value: JSONNode)],
        path: [String]
    ) -> String {
        var scalarLines: [String] = []
        var objectSections: [String] = []
        var arrayOfTableSections: [String] = []

        for pair in pairs {
            switch pair.value {
            case .object(let childPairs):
                let childPath = path + [pair.key]
                let header = "[" + childPath.map(tomlKey).joined(separator: ".") + "]"
                let body = emitTable(childPairs, path: childPath)
                if body.isEmpty {
                    objectSections.append(header)
                } else {
                    objectSections.append(header + "\n" + body)
                }
            case .array(let items) where !items.isEmpty && items.allSatisfy({ if case .object = $0 { return true }; return false }):
                // Array of tables.
                let childPath = path + [pair.key]
                let header = "[[" + childPath.map(tomlKey).joined(separator: ".") + "]]"
                for item in items {
                    guard case .object(let childPairs) = item else { continue }
                    let body = emitTable(childPairs, path: childPath)
                    if body.isEmpty {
                        arrayOfTableSections.append(header)
                    } else {
                        arrayOfTableSections.append(header + "\n" + body)
                    }
                }
            case .array(let items):
                scalarLines.append(tomlKey(pair.key) + " = " + tomlArray(items))
            default:
                scalarLines.append(tomlKey(pair.key) + " = " + tomlScalar(pair.value))
            }
        }

        var parts: [String] = []
        if !scalarLines.isEmpty {
            parts.append(scalarLines.joined(separator: "\n"))
        }
        parts.append(contentsOf: objectSections)
        parts.append(contentsOf: arrayOfTableSections)
        return parts.joined(separator: "\n\n")
    }

    private static func tomlArray(_ items: [JSONNode]) -> String {
        return "[" + items.map(tomlInline).joined(separator: ", ") + "]"
    }

    /// 把一个 JSON 值渲染成 TOML inline 值：对象 → inline table，数组 → array。
    /// 嵌套对象/数组必须递归渲染，否则会被 `tomlScalar` 兜底成空字符串。
    private static func tomlInline(_ node: JSONNode) -> String {
        switch node {
        case .object(let pairs):
            if pairs.isEmpty { return "{}" }
            let body = pairs
                .map { tomlKey($0.key) + " = " + tomlInline($0.value) }
                .joined(separator: ", ")
            return "{ " + body + " }"
        case .array(let items):
            return tomlArray(items)
        default:
            return tomlScalar(node)
        }
    }

    private static func tomlScalar(_ node: JSONNode) -> String {
        switch node {
        case .string(let s):
            return tomlString(s)
        case .number(let n):
            return n
        case .bool(let b):
            return b ? "true" : "false"
        case .null:
            // Requirement: JSON null → empty string in TOML.
            return "\"\""
        case .object, .array:
            return "\"\""
        }
    }

    private static func tomlKey(_ key: String) -> String {
        let bareAllowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "_-"))
        if !key.isEmpty && key.unicodeScalars.allSatisfy({ bareAllowed.contains($0) }) {
            return key
        }
        return tomlString(key)
    }

    private static func tomlString(_ value: String) -> String {
        var escaped = ""
        for ch in value {
            switch ch {
            case "\\": escaped += "\\\\"
            case "\"": escaped += "\\\""
            case "\n": escaped += "\\n"
            case "\r": escaped += "\\r"
            case "\t": escaped += "\\t"
            default: escaped.append(ch)
            }
        }
        return "\"\(escaped)\""
    }
}
