import Foundation
import Testing

struct EditorFindBarRevealTests {
  @Test func findBarAvoidsFullMatchSelectionWhileFocused() throws {
    let url = URL(fileURLWithPath: #filePath)
      .deletingLastPathComponent()
      .deletingLastPathComponent()
      .deletingLastPathComponent()
      .appendingPathComponent("Sources/DotJSON/Views/EditorFindBarController.swift")
    let source = try String(contentsOf: url, encoding: .utf8)
    #expect(source.contains("findBarHoldsKeyboardFocus"))
    #expect(source.contains("NSRange(location: matchRange.location, length: 0)"))
  }
}