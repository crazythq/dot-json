import Foundation

/// Serialize `JSONNode` to YAML without third-party dependencies.
///
/// Preserves object key order. Top-level arrays become YAML sequences.
public enum YAMLSerializer {
    public static func serialize(_ node: JSONNode, indent: String = "  ") -> String {
        emit(node, indent: indent, level: 0)
    }

    private static func emit(_ node: JSONNode, indent: String, level: Int) -> String {
        let pad = String(repeating: indent, count: level)
        switch node {
        case .object(let pairs):
            if pairs.isEmpty { return "{}" }
            return pairs.map { pair in
                let key = yamlKey(pair.key)
                switch pair.value {
                case .object(let inner) where inner.isEmpty:
                    return "\(pad)\(key): {}"
                case .array(let inner) where inner.isEmpty:
                    return "\(pad)\(key): []"
                case .object, .array:
                    let nested = emit(pair.value, indent: indent, level: level + 1)
                    return "\(pad)\(key):\n\(nested)"
                default:
                    return "\(pad)\(key): \(scalar(pair.value))"
                }
            }.joined(separator: "\n")
        case .array(let items):
            if items.isEmpty { return "[]" }
            return items.map { item in
                switch item {
                case .object(let inner) where inner.isEmpty:
                    return "\(pad)- {}"
                case .array(let inner) where inner.isEmpty:
                    return "\(pad)- []"
                case .object(let pairs):
                    // Inline first key on the dash line; remaining keys indented.
                    guard let first = pairs.first else { return "\(pad)- {}" }
                    let rest = Array(pairs.dropFirst())
                    let firstLine: String
                    switch first.value {
                    case .object, .array:
                        let nested = emit(first.value, indent: indent, level: level + 2)
                        firstLine = "\(pad)- \(yamlKey(first.key)):\n\(nested)"
                    default:
                        firstLine = "\(pad)- \(yamlKey(first.key)): \(scalar(first.value))"
                    }
                    if rest.isEmpty { return firstLine }
                    let restNode = JSONNode.object(rest)
                    let restText = emit(restNode, indent: indent, level: level + 1)
                    return "\(firstLine)\n\(restText)"
                case .array:
                    let nested = emit(item, indent: indent, level: level + 1)
                    return "\(pad)-\n\(nested)"
                default:
                    return "\(pad)- \(scalar(item))"
                }
            }.joined(separator: "\n")
        default:
            return scalar(node)
        }
    }

    private static func scalar(_ node: JSONNode) -> String {
        switch node {
        case .string(let s): return yamlString(s)
        case .number(let n): return n
        case .bool(let b): return b ? "true" : "false"
        case .null: return "null"
        default: return "null"
        }
    }

    private static func yamlKey(_ key: String) -> String {
        if key.isEmpty || needsQuoting(key) { return yamlString(key) }
        return key
    }

    private static func yamlString(_ value: String) -> String {
        var escaped = ""
        for ch in value {
            switch ch {
            case "\\": escaped += "\\\\"
            case "\"": escaped += "\\\""
            case "\n": escaped += "\\n"
            case "\r": escaped += "\\r"
            case "\t": escaped += "\\t"
            default:
                // 其余控制字符必须转义，否则产出非法 YAML。
                if let scalar = ch.unicodeScalars.first, scalar.value < 0x20 || scalar.value == 0x7F {
                    escaped += String(format: "\\x%02X", scalar.value)
                } else {
                    escaped.append(ch)
                }
            }
        }
        return "\"\(escaped)\""
    }

    private static func needsQuoting(_ value: String) -> Bool {
        if value.isEmpty { return true }
        let special = CharacterSet(charactersIn: ":#{}[],&*!|>'\"%@`")
        if value.unicodeScalars.contains(where: { special.contains($0) }) { return true }
        if value.first?.isWhitespace == true || value.last?.isWhitespace == true { return true }
        let lowered = value.lowercased()
        if ["true", "false", "null", "yes", "no", "~"].contains(lowered) { return true }
        if Double(value) != nil { return true }
        return false
    }
}
