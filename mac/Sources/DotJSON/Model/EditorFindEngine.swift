import Foundation

/// Shared find/replace matching for the editor find bar (v1.1.8).
struct EditorFindEngine: Sendable {
    struct Options: Equatable, Sendable {
        var matchCase = false
        var wholeWord = false
        var useRegex = false
        var findInSelection = false
        var preserveCase = false
    }

    struct Match: Equatable, Sendable {
        let range: NSRange
        /// Capture ranges in the full document. Index 0 is the whole match. Empty when the match is not a regex match.
        var groups: [NSRange] = []
    }

    enum ReplaceToken: Equatable, Sendable {
        case text(String)
        case group(Int)
    }

    /// Compute all matches in `haystack` under `options`.
    static func findMatches(
        in haystack: String,
        query: String,
        options: Options,
        selectionRanges: [NSRange] = []
    ) -> [Match] {
        guard !query.isEmpty else { return [] }
        let nsLength = (haystack as NSString).length

        let searchScopes: [NSRange]
        if options.findInSelection {
            let valid = selectionRanges.filter { $0.length > 0 && NSMaxRange($0) <= nsLength }
            if valid.isEmpty {
                searchScopes = [NSRange(location: 0, length: nsLength)]
            } else {
                searchScopes = valid.sorted { $0.location < $1.location }
            }
        } else {
            searchScopes = [NSRange(location: 0, length: nsLength)]
        }

        if options.useRegex || options.wholeWord {
            return regexMatches(
                in: haystack,
                query: query,
                options: options,
                scopes: searchScopes
            )
        }

        var compareOptions: NSString.CompareOptions = []
        if !options.matchCase {
            compareOptions.insert(.caseInsensitive)
        }
        let ns = haystack as NSString
        var results: [Match] = []
        for scope in searchScopes {
            var searchRange = scope
            while searchRange.length > 0 {
                let found = ns.range(of: query, options: compareOptions, range: searchRange)
                if found.location == NSNotFound { break }
                results.append(Match(range: found, groups: [found]))
                let nextLocation = NSMaxRange(found)
                if nextLocation >= NSMaxRange(scope) { break }
                searchRange = NSRange(location: nextLocation, length: NSMaxRange(scope) - nextLocation)
            }
        }
        return results
    }

    private static func regexMatches(
        in haystack: String,
        query: String,
        options: Options,
        scopes: [NSRange]
    ) -> [Match] {
        let pattern: String
        if options.useRegex {
            pattern = options.wholeWord ? ("\\b(?:" + query + ")\\b") : query
        } else {
            pattern = "\\b" + NSRegularExpression.escapedPattern(for: query) + "\\b"
        }
        var regexOptions: NSRegularExpression.Options = []
        if !options.matchCase {
            regexOptions.insert(.caseInsensitive)
        }
        guard let regex = try? NSRegularExpression(pattern: pattern, options: regexOptions) else {
            return []
        }
        var results: [Match] = []
        for scope in scopes {
            regex.enumerateMatches(in: haystack, options: [], range: scope) { match, _, _ in
                guard let match, match.range.length > 0 else { return }
                var groups: [NSRange] = []
                for index in 0..<match.numberOfRanges {
                    groups.append(match.range(at: index))
                }
                results.append(Match(range: match.range, groups: groups))
            }
        }
        return results
    }

    /// Shift pinned editor selection scopes after a replacement changes text length.
    static func adjustSelectionRanges(
        _ ranges: [NSRange],
        forReplacementAt replacedRange: NSRange,
        replacementLength: Int
    ) -> [NSRange] {
        let delta = replacementLength - replacedRange.length
        guard delta != 0 else { return ranges }
        let editStart = replacedRange.location
        let editEnd = NSMaxRange(replacedRange)
        return ranges.map { pin in
            adjustSelectionRange(
                pin,
                editStart: editStart,
                editEnd: editEnd,
                delta: delta,
                replacementLength: replacementLength
            )
        }
    }

    private static func adjustSelectionRange(
        _ pin: NSRange,
        editStart: Int,
        editEnd: Int,
        delta: Int,
        replacementLength: Int
    ) -> NSRange {
        let pinStart = pin.location
        let pinEnd = NSMaxRange(pin)
        if editEnd <= pinStart {
            return NSRange(location: pinStart + delta, length: pin.length)
        }
        if editStart >= pinEnd {
            return pin
        }
        var newStart = pinStart
        var newEnd = pinEnd + delta
        if editStart < pinStart {
            newStart = editStart + replacementLength
        }
        if newEnd < newStart {
            newEnd = newStart
        }
        return NSRange(location: newStart, length: newEnd - newStart)
    }

    /// Apply preserve-case transformation of `template` using `original`'s casing pattern.
    static func preservedCaseReplacement(template: String, original: String) -> String {
        if !original.isEmpty, original == original.uppercased(), original != original.lowercased() {
            return template.uppercased()
        }
        if original == original.lowercased() {
            return template.lowercased()
        }
        if let first = original.first,
           String(first) == String(first).uppercased(),
           original.dropFirst() == original.dropFirst().lowercased() {
            guard let tFirst = template.first else { return template }
            return String(tFirst).uppercased() + template.dropFirst().lowercased()
        }
        return template
    }

    /// Parse a regex replacement string.
    /// `$$` is `$`, `$&` and `$0` are the whole match, `$1`...`$99` are capture groups.
    static func parseReplaceString(_ replaceString: String) -> [ReplaceToken] {
        let chars = Array(replaceString)
        var tokens: [ReplaceToken] = []
        var buffer = ""
        func flush() {
            if !buffer.isEmpty {
                tokens.append(.text(buffer))
                buffer = ""
            }
        }
        var i = 0
        while i < chars.count {
            let ch = chars[i]
            if ch != "$" {
                buffer.append(ch)
                i += 1
                continue
            }
            let next: Character? = i + 1 < chars.count ? chars[i + 1] : nil
            if next == "$" {
                buffer.append("$")
                i += 2
                continue
            }
            if next == "&" || next == "0" {
                flush()
                tokens.append(.group(0))
                i += 2
                continue
            }
            if let next, next >= "1", next <= "9" {
                var index = Int(String(next))!
                i += 2
                if i < chars.count, chars[i] >= "0", chars[i] <= "9" {
                    index = index * 10 + Int(String(chars[i]))!
                    i += 1
                }
                flush()
                tokens.append(.group(index))
                continue
            }
            buffer.append("$")
            i += 1
        }
        flush()
        return tokens
    }

    /// VS Code fallback: `$12` with only group 1 becomes group 1 plus "2". Still missing groups become `$...`.
    static func substituteGroup(groups: [String]?, index: Int) -> String {
        guard let groups else { return "" }
        if index == 0 { return groups.first ?? "" }
        var remainder = ""
        var n = index
        while n > 0 {
            if n < groups.count { return groups[n] + remainder }
            remainder = String(n % 10) + remainder
            n = n / 10
        }
        return "$" + remainder
    }

    /// Expand `$` references only for regex replacements. Literal replacements stay unchanged.
    static func regexReplacement(
        template: String,
        match: Match,
        in text: String,
        useRegex: Bool,
        preserveCase: Bool
    ) -> String {
        let source = text as NSString
        let original = source.substring(with: match.range)
        guard useRegex else {
            return preserveCase ? preservedCaseReplacement(template: template, original: original) : template
        }
        let tokens = parseReplaceString(template)
        let groups: [String] = match.groups.map { groupRange in
            guard groupRange.location != NSNotFound,
                  groupRange.location >= 0,
                  NSMaxRange(groupRange) <= source.length else {
                return ""
            }
            return source.substring(with: groupRange)
        }
        let resolvedGroups = groups.isEmpty ? [original] : groups
        let isStatic = tokens.allSatisfy { token in
            if case .text = token { return true }
            return false
        }
        if isStatic {
            var staticValue = ""
            for token in tokens {
                if case .text(let value) = token { staticValue += value }
            }
            return preserveCase ? preservedCaseReplacement(template: staticValue, original: original) : staticValue
        }
        var out = ""
        for token in tokens {
            switch token {
            case .text(let value):
                out += value
            case .group(let index):
                out += substituteGroup(groups: resolvedGroups, index: index)
            }
        }
        return out
    }
}
