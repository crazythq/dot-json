import Foundation
import Testing

struct EditorFindBarLayoutTests {
    @Test func findBarUsesFixedCountColumnAndLeadingStackAlignment() throws {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("Sources/DotJSON/Views/EditorFindBarController.swift")
        let source = try String(contentsOf: url, encoding: .utf8)
        #expect(source.contains("bodyColumn.alignment = .leading"))
        #expect(source.contains("countColumnWidth"))
        #expect(source.contains("replaceRow.widthAnchor.constraint(equalTo: findRow.widthAnchor)"))
        #expect(source.contains("replaceCountColumn"))
    }
}