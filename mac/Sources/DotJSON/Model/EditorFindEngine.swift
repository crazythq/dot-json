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
                results.append(Match(range: found))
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
                results.append(Match(range: match.range))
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
}
