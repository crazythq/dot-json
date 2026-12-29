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

        let metricsURL = url.deletingLastPathComponent().appendingPathComponent("EditorFindBarMetrics.swift")
        let metrics = try String(contentsOf: metricsURL, encoding: .utf8)
        #expect(metrics.contains("widgetWidth: CGFloat = 450"))
        #expect(metrics.contains("countColumnWidth: CGFloat = 76"))
    }
}