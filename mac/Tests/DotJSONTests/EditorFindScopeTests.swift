import Foundation
import Testing
@testable import DotJSON

struct EditorFindScopeTests {
    @Test func shortensPinnedScopeAfterInSelectionReplaceAll() {
        let text = "aa xx bb bb aa"
        var pins = [NSRange(location: 6, length: 5)]
        let replacements: [(NSRange, String)] = [
            (NSRange(location: 9, length: 2), ""),
            (NSRange(location: 6, length: 2), ""),
        ]
        var current = text
        for (range, rep) in replacements {
            pins = EditorFindEngine.adjustSelectionRanges(
                pins,
                forReplacementAt: range,
                replacementLength: (rep as NSString).length
            )
            current = (current as NSString).replacingCharacters(in: range, with: rep)
        }
        #expect(current == "aa xx   aa")
        let hits = EditorFindEngine.findMatches(
            in: current,
            query: "aa",
            options: EditorFindEngine.Options(findInSelection: true),
            selectionRanges: pins
        )
        #expect(hits.isEmpty)
    }

    @Test func lengthensPinnedScopeKeepsLaterMatch() {
        let text = "xx aa aa yy"
        var pins = [NSRange(location: 3, length: 5)]
        let repRange = NSRange(location: 3, length: 2)
        pins = EditorFindEngine.adjustSelectionRanges(
            pins,
            forReplacementAt: repRange,
            replacementLength: 4
        )
        let current = (text as NSString).replacingCharacters(in: repRange, with: "ZZZZ")
        let hits = EditorFindEngine.findMatches(
            in: current,
            query: "aa",
            options: EditorFindEngine.Options(findInSelection: true),
            selectionRanges: pins
        )
        #expect(hits.count == 1)
    }

    @Test func multiplePinnedRangesShiftIndependently() {
        let pins = [
            NSRange(location: 10, length: 5),
            NSRange(location: 25, length: 3),
        ]
        let adjusted = EditorFindEngine.adjustSelectionRanges(
            pins,
            forReplacementAt: NSRange(location: 0, length: 2),
            replacementLength: 0
        )
        #expect(adjusted[0].location == 8)
        #expect(adjusted[1].location == 23)
    }
}