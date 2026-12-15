import Foundation

/// 把 `{键=值}` 和同类数组转成紧凑 JSON。
///
/// 值里的逗号一直保留到下一个「键=」之前。值里再出现 `=` 则失败。
/// 只有精确的 `null` 是 JSON null，其余未加引号的文本都是字符串。
enum KeyValueLiteralRepairer {
    /// 尝试按键值语法修复。文本不属于这套语法时返回 nil。
    static func repair(_ input: String) throws(JSONRepairer.RepairError) -> String? {
        var layout = input.hasPrefix("\u{FEFF}") ? String(input.dropFirst()) : input
        for _ in 0..<64 {
            let trimmed = layout.trimmingCharacters(in: .whitespacesAndNewlines)
            if let peeled = peelOuter(trimmed), peeled != trimmed {
                layout = peeled
                continue
            }
            return try convert(layout)
        }
        return nil
    }

    /// 去掉两端多余括号。配不上、或外层不是键值对时才剥。
    private static func peelOuter(_ text: String) -> String? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        if let first = trimmed.first, first == "}" || first == "]" {
            return String(trimmed.dropFirst()).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        if isWrapper(trimmed) {
            return String(trimmed.dropFirst().dropLast()).trimmingCharacters(in: .whitespacesAndNewlines)
        }
        if matchEnd(trimmed) == nil {
            let rest = String(trimmed.dropFirst()).trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.first == "{" || trimmed.first == "[", rest.first == "{" || rest.first == "[" {
                return rest
            }
            return nil
        }
        if let end = matchEnd(trimmed), end < trimmed.endIndex {
            let rest = trimmed[end...].trimmingCharacters(in: .whitespacesAndNewlines)
            if !rest.isEmpty, rest.allSatisfy(isLooseBracket), let last = trimmed.last, isLooseBracket(last) {
                return String(trimmed.dropLast()).trimmingCharacters(in: .whitespacesAndNewlines)
            }
        }
        return nil
    }

    /// 外层括号包住的不是键值对，而是另一段对象或数组。
    private static func isWrapper(_ text: String) -> Bool {
        guard text.first == "{", text.last == "}", matchEnd(text) == text.endIndex else { return false }
        let inner = text.dropFirst().dropLast().trimmingCharacters(in: .whitespacesAndNewlines)
        guard inner.first == "{" || inner.first == "[" else { return false }
        return !hasStructuralEquals(text)
    }

    private static func convert(_ layout: String) throws(JSONRepairer.RepairError) -> String? {
        let trimmed = layout.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let parts = split(trimmed) else { return nil }
        if parts.count == 1, !hasStructuralEquals(parts[0]) {
            do {
                let repaired = try PythonLiteralRepairer.repair(layout)
                guard (try? JSONFormatter.validate(repaired)) != nil else { return nil }
                return repaired
            } catch {
                guard parts[0].first == "[" else { throw error }
                return try EqualsParser.parse(parts[0])
            }
        }
        return try join(parts)
    }

    private static func join(_ parts: [String]) throws(JSONRepairer.RepairError) -> String {
        var lines: [String] = []
        for part in parts {
            lines.append(try repairPart(part))
        }
        return lines.joined(separator: "\n")
    }

    private static func repairPart(_ part: String) throws(JSONRepairer.RepairError) -> String {
        var text = part.trimmingCharacters(in: .whitespacesAndNewlines)
        for _ in 0..<16 {
            guard let peeled = peelOuter(text), peeled != text else { break }
            if let nested = split(peeled), nested.count > 1 {
                return try join(nested)
            }
            text = peeled
        }
        if (try? JSONFormatter.validate(text)) != nil {
            return text
        }
        if !hasStructuralEquals(text) {
            do {
                let repaired = try PythonLiteralRepairer.repair(text)
                if (try? JSONFormatter.validate(repaired)) != nil {
                    return repaired
                }
            } catch {
                if text.first == "[" {
                    return try EqualsParser.parse(text)
                }
                throw error
            }
        }
        return try EqualsParser.parse(text)
    }

    /// 顶层对象或数组之间只能有空白和逗号。
    private static func split(_ text: String) -> [String]? {
        var parts: [String] = []
        var index = text.startIndex
        while index < text.endIndex {
            while index < text.endIndex, text[index].isWhitespace || text[index] == "," {
                index = text.index(after: index)
            }
            if index == text.endIndex { break }
            guard text[index] == "{" || text[index] == "[",
                  let end = matchEnd(text, from: index) else {
                return nil
            }
            parts.append(String(text[index..<end]))
            index = end
        }
        return parts.isEmpty ? nil : parts
    }

    /// 深度为 1 的 `=` 才是键值分隔符。字符串和更深层嵌套里的 `=` 不算。
    private static func hasStructuralEquals(_ text: String) -> Bool {
        var depth = 0
        var quote: Character?
        var escaped = false
        for character in text {
            if quote != nil {
                if escaped {
                    escaped = false
                } else if character == "\\" {
                    escaped = true
                } else if character == quote {
                    quote = nil
                }
                continue
            }
            if character == "\"" || character == "'" {
                quote = character
                continue
            }
            if character == "{" || character == "[" {
                depth += 1
                continue
            }
            if character == "}" || character == "]" {
                depth = max(0, depth - 1)
                continue
            }
            if character == "=" && depth == 1 {
                return true
            }
        }
        return false
    }

    private static func matchEnd(_ text: String, from start: String.Index? = nil) -> String.Index? {
        let start = start ?? text.startIndex
        guard start < text.endIndex else { return nil }
        let opening = text[start]
        guard opening == "{" || opening == "[" else { return nil }
        var stack: [Character] = []
        var index = start
        var quote: Character?
        var escaped = false
        while index < text.endIndex {
            let character = text[index]
            if quote != nil {
                if escaped {
                    escaped = false
                } else if character == "\\" {
                    escaped = true
                } else if character == quote {
                    quote = nil
                }
                index = text.index(after: index)
                continue
            }
            if character == "\"" || character == "'" {
                quote = character
                index = text.index(after: index)
                continue
            }
            if character == "{" || character == "[" {
                stack.append(character)
            } else if character == "}" || character == "]" {
                guard let open = stack.popLast(),
                      (open == "{" && character == "}") || (open == "[" && character == "]") else {
                    return nil
                }
                if stack.isEmpty {
                    return text.index(after: index)
                }
            }
            index = text.index(after: index)
        }
        return nil
    }

    private static func isLooseBracket(_ character: Character) -> Bool {
        character == "{" || character == "}" || character == "[" || character == "]"
    }

    /// 解析一段 `{键=值}` 或 `[值, 值]`。
    private struct EqualsParser {
        let text: String
        var index: String.Index

        static func parse(_ text: String) throws(JSONRepairer.RepairError) -> String {
            var parser = EqualsParser(text: text, index: text.startIndex)
            parser.skipWhitespace()
            let value = try parser.parseValue(inArray: false)
            parser.skipWhitespace()
            guard parser.index == text.endIndex else {
                throw failure("Input cannot be repaired without guessing.", kind: .invalidResult)
            }
            return value
        }

        private mutating func parseValue(inArray: Bool) throws(JSONRepairer.RepairError) -> String {
            skipWhitespace()
            if peek() == "{" {
                guard let end = KeyValueLiteralRepairer.matchEnd(text, from: index) else {
                    throw failure("Input cannot be repaired without guessing.", kind: .invalidResult)
                }
                let slice = String(text[index..<end])
                if KeyValueLiteralRepairer.hasStructuralEquals(slice) || isEmptyObject(slice) {
                    return try parseObject()
                }
                index = end
                return encodeJSONString(slice)
            }
            if peek() == "[" { return try parseArray() }
            return try parseScalar(inArray: inArray)
        }

        /// `{}` 仍是空对象。没有 `=` 的 `{image:2}` 是一段字符串。
        private func isEmptyObject(_ text: String) -> Bool {
            guard text.first == "{", text.last == "}" else { return false }
            return text.dropFirst().dropLast().trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }

        private mutating func parseObject() throws(JSONRepairer.RepairError) -> String {
            guard consume("{") else {
                throw failure("Input cannot be repaired without guessing.", kind: .invalidResult)
            }
            skipWhitespace()
            if consume("}") { return "{}" }
            var pairs: [(String, String)] = []
            while index < text.endIndex {
                skipWhitespace()
                let key = try readKey()
                guard consume("=") else {
                    throw failure("Input cannot be repaired without guessing.", kind: .invalidResult)
                }
                let value = try parseValue(inArray: false)
                if let existing = pairs.firstIndex(where: { $0.0 == key }) {
                    pairs[existing].1 = value
                } else {
                    pairs.append((key, value))
                }
                skipWhitespace()
                if consume(",") {
                    skipWhitespace()
                    if consume("}") { break }
                    continue
                }
                guard consume("}") else {
                    throw failure("Input cannot be repaired without guessing.", kind: .invalidResult)
                }
                break
            }
            let body = pairs.map { "\(encodeJSONString($0.0)):\($0.1)" }.joined(separator: ",")
            return "{\(body)}"
        }

        private mutating func parseArray() throws(JSONRepairer.RepairError) -> String {
            guard consume("[") else {
                throw failure("Input cannot be repaired without guessing.", kind: .invalidResult)
            }
            skipWhitespace()
            if consume("]") { return "[]" }
            var items: [String] = []
            while index < text.endIndex {
                items.append(try parseValue(inArray: true))
                skipWhitespace()
                if consume(",") {
                    skipWhitespace()
                    if consume("]") { break }
                    continue
                }
                guard consume("]") else {
                    throw failure("Input cannot be repaired without guessing.", kind: .invalidResult)
                }
                break
            }
            return "[\(items.joined(separator: ","))]"
        }

        private mutating func readKey() throws(JSONRepairer.RepairError) -> String {
            let start = index
            while index < text.endIndex {
                let character = text[index]
                if character == "=" || character == "}" || character == "," { break }
                index = text.index(after: index)
            }
            let key = String(text[start..<index]).trimmingCharacters(in: .whitespacesAndNewlines)
            guard !key.isEmpty else {
                throw failure("Object key is empty.")
            }
            return key
        }

        private mutating func parseScalar(inArray: Bool) throws(JSONRepairer.RepairError) -> String {
            let start = index
            var end = index
            while index < text.endIndex {
                let character = text[index]
                if character == "=" {
                    throw failure("Equals sign inside a value cannot be repaired.")
                }
                if character == "," {
                    if inArray || commaEndsObjectValue() { break }
                    index = text.index(after: index)
                    end = index
                    continue
                }
                if character == "}" || character == "]" { break }
                index = text.index(after: index)
                end = index
            }
            let raw = String(text[start..<end]).trimmingCharacters(in: .whitespacesAndNewlines)
            if inArray && raw.isEmpty {
                throw failure("Input cannot be repaired without guessing.", kind: .invalidResult)
            }
            if raw.isEmpty { return "\"\"" }
            if raw == "null" { return "null" }
            return encodeJSONString(raw)
        }

        /// 逗号后面是下一个键，或是结尾括号时，这个逗号不属于值。
        private func commaEndsObjectValue() -> Bool {
            var cursor = text.index(after: index)
            while cursor < text.endIndex, text[cursor].isWhitespace {
                cursor = text.index(after: cursor)
            }
            if cursor == text.endIndex || text[cursor] == "}" || text[cursor] == "]" {
                return true
            }
            var keyEnd = cursor
            while keyEnd < text.endIndex {
                let character = text[keyEnd]
                if character == "=" {
                    let key = String(text[cursor..<keyEnd]).trimmingCharacters(in: .whitespacesAndNewlines)
                    return !key.isEmpty
                }
                if character == "," || character == "}" || character == "]"
                    || character == "{" || character == "[" {
                    return false
                }
                keyEnd = text.index(after: keyEnd)
            }
            return false
        }

        private func peek() -> Character? {
            index < text.endIndex ? text[index] : nil
        }

        private mutating func consume(_ expected: Character) -> Bool {
            guard peek() == expected else { return false }
            index = text.index(after: index)
            return true
        }

        private mutating func skipWhitespace() {
            while index < text.endIndex, text[index].isWhitespace {
                index = text.index(after: index)
            }
        }
    }

    private static func encodeJSONString(_ value: String) -> String {
        guard let data = try? JSONSerialization.data(
            withJSONObject: [value],
            options: [.withoutEscapingSlashes]
        ), var encoded = String(data: data, encoding: .utf8) else {
            return "\"\""
        }
        encoded.removeFirst()
        encoded.removeLast()
        return encoded
    }

    private static func failure(
        _ message: String,
        kind: JSONRepairer.RepairError.Kind = .unsupportedSyntax
    ) -> JSONRepairer.RepairError {
        JSONRepairer.RepairError(kind: kind, message: message)
    }
}
