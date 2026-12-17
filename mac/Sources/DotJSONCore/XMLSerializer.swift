import Foundation

/// Serialize `JSONNode` to a simple XML document without third-party dependencies.
///
/// - Top-level arrays are rejected.
/// - Object keys become element names (invalid chars sanitized).
/// - Preserves object key order.
public enum XMLSerializer {
    public enum SerializeError: Error, LocalizedError, Equatable, Sendable {
        case topLevelArray
        case unsupported

        public var errorDescription: String? {
            switch self {
            case .topLevelArray:
                return "XML conversion failed: top-level array is not supported."
            case .unsupported:
                return "Conversion to XML failed."
            }
        }
    }

    public static func serialize(_ node: JSONNode, indent: String = "  ") throws -> String {
        switch node {
        case .array:
            throw SerializeError.topLevelArray
        case .object(let pairs):
            let body = pairs.map { emitElement(name: $0.key, value: $0.value, indent: indent, level: 1) }
                .joined(separator: "\n")
            if body.isEmpty {
                return "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<root/>"
            }
            return "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<root>\n\(body)\n</root>"
        default:
            let inner = emitElement(name: "value", value: node, indent: indent, level: 1)
            return "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<root>\n\(inner)\n</root>"
        }
    }

    private static func emitElement(
        name: String,
        value: JSONNode,
        indent: String,
        level: Int
    ) -> String {
        let pad = String(repeating: indent, count: level)
        let tag = sanitizeName(name)
        switch value {
        case .object(let pairs):
            if pairs.isEmpty {
                return "\(pad)<\(tag)/>"
            }
            let children = pairs.map {
                emitElement(name: $0.key, value: $0.value, indent: indent, level: level + 1)
            }.joined(separator: "\n")
            return "\(pad)<\(tag)>\n\(children)\n\(pad)</\(tag)>"
        case .array(let items):
            if items.isEmpty {
                return "\(pad)<\(tag)/>"
            }
            // Repeat the same element name for each array item.
            return items.map { item in
                emitElement(name: name, value: item, indent: indent, level: level)
            }.joined(separator: "\n")
        case .null:
            return "\(pad)<\(tag)/>"
        default:
            return "\(pad)<\(tag)>\(escapeText(scalarText(value)))</\(tag)>"
        }
    }

    private static func scalarText(_ node: JSONNode) -> String {
        switch node {
        case .string(let s): return s
        case .number(let n): return n
        case .bool(let b): return b ? "true" : "false"
        case .null: return ""
        default: return ""
        }
    }

    private static func escapeText(_ value: String) -> String {
        var out = ""
        for ch in value {
            switch ch {
            case "&": out += "&amp;"
            case "<": out += "&lt;"
            case ">": out += "&gt;"
            case "\"": out += "&quot;"
            case "'": out += "&apos;"
            default: out.append(ch)
            }
        }
        return out
    }

    /// Make a usable XML element name from a JSON key.
    private static func sanitizeName(_ raw: String) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let base = trimmed.isEmpty ? "item" : trimmed
        var result = ""
        for (index, ch) in base.enumerated() {
            let allowed = ch.isLetter || ch.isNumber || ch == "_" || ch == "-" || ch == "."
            if index == 0 {
                if ch.isLetter || ch == "_" {
                    result.append(ch)
                } else {
                    result.append("_")
                    if allowed { result.append(ch) }
                }
            } else if allowed {
                result.append(ch)
            } else {
                result.append("_")
            }
        }
        return result.isEmpty ? "item" : result
    }
}
