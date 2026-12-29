import Foundation
import Testing
@testable import DotJSON

@Suite struct EditorFindRegexReplacementTests {
    @Test func expandsCaptureGroupsOnlyWhenRegexIsOn() {
        let text = "ab-12"
        var options = EditorFindEngine.Options()
        options.useRegex = true
        let matches = EditorFindEngine.findMatches(in: text, query: "([a-z]+)-(\\d+)", options: options)
        #expect(matches.count == 1)
        let expanded = EditorFindEngine.regexReplacement(
            template: "$2:$1",
            match: matches[0],
            in: text,
            useRegex: true,
            preserveCase: false
        )
        #expect(expanded == "12:ab")

        let literal = EditorFindEngine.regexReplacement(
            template: "$1",
            match: matches[0],
            in: text,
            useRegex: false,
            preserveCase: false
        )
        #expect(literal == "$1")
    }

    @Test func supportsWholeMatchAndEscapedDollar() {
        let text = "Name"
        var options = EditorFindEngine.Options()
        options.useRegex = true
        let matches = EditorFindEngine.findMatches(in: text, query: "Name", options: options)
        let expanded = EditorFindEngine.regexReplacement(
            template: "$&-$$",
            match: matches[0],
            in: text,
            useRegex: true,
            preserveCase: false
        )
        #expect(expanded == "Name-$")
    }
}
