import Foundation

/// JSON 文本与 `JSONNode` 之间转换的唯一入口。
public enum JSONParser {
    /// JSON 解析过程中可能出现的确定性错误。
    public enum ParseError: Error, LocalizedError, Sendable {
        case invalidJSON(detail: String, byteOffset: Int?)
        case notJSONObjectOrArray

        /// 面向用户的错误说明。
        public var errorDescription: String? {
            switch self {
            case .invalidJSON(let detail, _): return detail
            case .notJSONObjectOrArray: return "Top-level value must be an object or array."
            }
        }

        /// Foundation 提供的 UTF-8 错误字节偏移。
        public var byteOffset: Int? {
            guard case .invalidJSON(_, let byteOffset) = self else { return nil }
            return byteOffset
        }
    }

    /// 将 JSON 字符串解析为树节点。
    ///
    /// - Parameter text: UTF-8 JSON 文本。
    /// - Returns: 解析后的 JSON 树。
    /// - Throws: 文本编码或 JSON 语法无效时抛出 `ParseError`。
    public static func parse(_ text: String) throws(ParseError) -> JSONNode {
        if let byteOffset = StrictJSONSyntax.trailingCommaByteOffset(in: text) {
            throw .invalidJSON(
                detail: "Trailing commas are not valid JSON.",
                byteOffset: byteOffset
            )
        }

        guard let data = text.data(using: .utf8) else {
            throw .invalidJSON(detail: "Invalid UTF-8 encoding.", byteOffset: nil)
        }

        do {
            _ = try JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])
        } catch {
            let cocoaError = error as NSError
            let detail = cocoaError.userInfo[NSDebugDescriptionErrorKey] as? String
                ?? cocoaError.localizedDescription
            let byteOffset = cocoaError.userInfo["NSJSONSerializationErrorIndex"] as? Int
            throw .invalidJSON(detail: detail, byteOffset: byteOffset)
        }
        var reader = OrderedJSONReader(text: text)
        return try reader.read()
    }

    /// 将 JSON 树序列化为紧凑 JSON。
    ///
    /// - Parameter node: 待序列化的节点。
    /// - Returns: 对象键保持树中现有顺序的紧凑 JSON 字符串。
    public static func serialize(_ node: JSONNode) -> String {
        render(node, indent: nil, level: 0)
    }

    /// 按给定缩进输出 JSON，对象键保持树中现有顺序。
    static func renderPretty(_ node: JSONNode, indent: String) -> String {
        render(node, indent: indent, level: 0)
    }

    /// 递归输出节点。`indent` 为空时输出紧凑文本。
    private static func render(_ node: JSONNode, indent: String?, level: Int) -> String {
        switch node {
        case .object(let pairs):
            guard !pairs.isEmpty else { return "{}" }
            if let indent {
                let prefix = String(repeating: indent, count: level)
                let childPrefix = String(repeating: indent, count: level + 1)
                let items = pairs.map { pair in
                    "\(childPrefix)\(encodeString(pair.key)): \(render(pair.value, indent: indent, level: level + 1))"
                }
                return "{\n\(items.joined(separator: ",\n"))\n\(prefix)}"
            }
            let items = pairs.map { pair in
                "\(encodeString(pair.key)):\(render(pair.value, indent: nil, level: 0))"
            }
            return "{\(items.joined(separator: ","))}"
        case .array(let items):
            guard !items.isEmpty else { return "[]" }
            if let indent {
                let prefix = String(repeating: indent, count: level)
                let childPrefix = String(repeating: indent, count: level + 1)
                let lines = items.map {
                    "\(childPrefix)\(render($0, indent: indent, level: level + 1))"
                }
                return "[\n\(lines.joined(separator: ",\n"))\n\(prefix)]"
            }
            return "[\(items.map { render($0, indent: nil, level: 0) }.joined(separator: ","))]"
        case .string(let value):
            return encodeString(value)
        case .number(let value):
            return value
        case .bool(let value):
            return value ? "true" : "false"
        case .null:
            return "null"
        }
    }

    /// 按 JSON 字符串规则编码，不转义斜杠和非 ASCII 字符。
    private static func encodeString(_ value: String) -> String {
        var encoded = "\""
        encoded.reserveCapacity(value.utf8.count + 2)
        for scalar in value.unicodeScalars {
            switch scalar.value {
            case 0x22:
                encoded += "\\\""
            case 0x5C:
                encoded += "\\\\"
            case 0x08:
                encoded += "\\b"
            case 0x0C:
                encoded += "\\f"
            case 0x0A:
                encoded += "\\n"
            case 0x0D:
                encoded += "\\r"
            case 0x09:
                encoded += "\\t"
            case 0x00...0x1F:
                encoded += String(format: "\\u%04x", scalar.value)
            default:
                encoded.unicodeScalars.append(scalar)
            }
        }
        encoded += "\""
        return encoded
    }
}

/// 按原文顺序读取 JSON。重复键保留第一次出现的位置，值用最后一次。
private struct OrderedJSONReader {
    private let text: String
    private var index: String.Index

    init(text: String) {
        self.text = text
        self.index = text.startIndex
    }

    mutating func read() throws(JSONParser.ParseError) -> JSONNode {
        skipWhitespace()
        let value = try parseValue()
        skipWhitespace()
        guard index == text.endIndex else {
            throw failure("Invalid JSON.")
        }
        return value
    }

    private mutating func parseValue() throws(JSONParser.ParseError) -> JSONNode {
        skipWhitespace()
        guard index < text.endIndex else { throw failure("Invalid JSON.") }
        switch text[index] {
        case "{":
            return try parseObject()
        case "[":
            return try parseArray()
        case "\"":
            return .string(try parseString())
        case "t":
            try expectLiteral("true")
            return .bool(true)
        case "f":
            try expectLiteral("false")
            return .bool(false)
        case "n":
            try expectLiteral("null")
            return .null
        default:
            return try parseNumber()
        }
    }

    private mutating func parseObject() throws(JSONParser.ParseError) -> JSONNode {
        advance()
        skipWhitespace()
        var pairs: [(key: String, value: JSONNode)] = []
        if peek() == "}" {
            advance()
            return .object(pairs)
        }
        while true {
            guard peek() == "\"" else { throw failure("Invalid JSON.") }
            let key = try parseString()
            skipWhitespace()
            guard peek() == ":" else { throw failure("Invalid JSON.") }
            advance()
            let value = try parseValue()
            if let existing = pairs.firstIndex(where: { $0.key == key }) {
                pairs[existing].value = value
            } else {
                pairs.append((key: key, value: value))
            }
            skipWhitespace()
            if peek() == "," {
                advance()
                skipWhitespace()
                continue
            }
            guard peek() == "}" else { throw failure("Invalid JSON.") }
            advance()
            return .object(pairs)
        }
    }

    private mutating func parseArray() throws(JSONParser.ParseError) -> JSONNode {
        advance()
        skipWhitespace()
        var items: [JSONNode] = []
        if peek() == "]" {
            advance()
            return .array(items)
        }
        while true {
            items.append(try parseValue())
            skipWhitespace()
            if peek() == "," {
                advance()
                skipWhitespace()
                continue
            }
            guard peek() == "]" else { throw failure("Invalid JSON.") }
            advance()
            return .array(items)
        }
    }

    private mutating func parseString() throws(JSONParser.ParseError) -> String {
        advance()
        var result = ""
        while index < text.endIndex {
            let character = text[index]
            if character == "\\" {
                advance()
                result += try parseEscape()
            } else if character == "\"" {
                advance()
                return result
            } else if let scalar = character.unicodeScalars.first, scalar.value < 0x20 {
                throw failure("Invalid JSON.")
            } else {
                result.append(character)
                advance()
            }
        }
        throw failure("Invalid JSON.")
    }

    private mutating func parseEscape() throws(JSONParser.ParseError) -> String {
        guard index < text.endIndex else { throw failure("Invalid JSON.") }
        let character = text[index]
        advance()
        switch character {
        case "\"": return "\""
        case "\\": return "\\"
        case "/": return "/"
        case "b": return "\u{08}"
        case "f": return "\u{0C}"
        case "n": return "\n"
        case "r": return "\r"
        case "t": return "\t"
        case "u": return try parseUnicodeEscape()
        default: throw failure("Invalid JSON.")
        }
    }

    private mutating func parseUnicodeEscape() throws(JSONParser.ParseError) -> String {
        let unit = try parseHex4()
        if (0xD800...0xDBFF).contains(unit) {
            guard peek() == "\\" else { throw failure("Invalid JSON.") }
            advance()
            guard peek() == "u" else { throw failure("Invalid JSON.") }
            advance()
            let low = try parseHex4()
            guard (0xDC00...0xDFFF).contains(low) else { throw failure("Invalid JSON.") }
            let scalar = 0x10000 + ((unit - 0xD800) << 10) + (low - 0xDC00)
            guard let unicode = UnicodeScalar(scalar) else { throw failure("Invalid JSON.") }
            return String(unicode)
        }
        guard let unicode = UnicodeScalar(unit) else { throw failure("Invalid JSON.") }
        return String(unicode)
    }

    private mutating func parseHex4() throws(JSONParser.ParseError) -> UInt32 {
        guard let end = text.index(index, offsetBy: 4, limitedBy: text.endIndex) else {
            throw failure("Invalid JSON.")
        }
        guard let value = UInt32(text[index..<end], radix: 16) else {
            throw failure("Invalid JSON.")
        }
        index = end
        return value
    }

    private mutating func parseNumber() throws(JSONParser.ParseError) -> JSONNode {
        let start = index
        if peek() == "-" { advance() }
        guard index < text.endIndex, text[index].isNumber else { throw failure("Invalid JSON.") }
        if text[index] == "0" {
            advance()
        } else {
            while index < text.endIndex, text[index].isNumber { advance() }
        }
        if peek() == "." {
            advance()
            guard index < text.endIndex, text[index].isNumber else { throw failure("Invalid JSON.") }
            while index < text.endIndex, text[index].isNumber { advance() }
        }
        if peek() == "e" || peek() == "E" {
            advance()
            if peek() == "+" || peek() == "-" { advance() }
            guard index < text.endIndex, text[index].isNumber else { throw failure("Invalid JSON.") }
            while index < text.endIndex, text[index].isNumber { advance() }
        }
        return .number(canonicalNumber(String(text[start..<index])))
    }

    private func canonicalNumber(_ literal: String) -> String {
        guard let data = literal.data(using: .utf8),
              let number = try? JSONSerialization.jsonObject(
                with: data,
                options: [.fragmentsAllowed]
              ) as? NSNumber,
              CFGetTypeID(number) != CFBooleanGetTypeID() else {
            return literal
        }
        return number.stringValue
    }

    private mutating func expectLiteral(_ literal: String) throws(JSONParser.ParseError) {
        guard text[index...].hasPrefix(literal) else { throw failure("Invalid JSON.") }
        index = text.index(index, offsetBy: literal.count)
    }

    private mutating func skipWhitespace() {
        while index < text.endIndex, text[index] == " " || text[index] == "\n"
            || text[index] == "\r" || text[index] == "\t" {
            advance()
        }
    }

    private func peek() -> Character? {
        index < text.endIndex ? text[index] : nil
    }

    private mutating func advance() {
        index = text.index(after: index)
    }

    private func failure(_ detail: String) -> JSONParser.ParseError {
        .invalidJSON(detail: detail, byteOffset: text[..<index].utf8.count)
    }
}
