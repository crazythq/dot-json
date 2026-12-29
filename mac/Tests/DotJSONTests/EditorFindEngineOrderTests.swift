import Foundation
import Testing
@testable import DotJSON

struct EditorFindEngineOrderTests {
  @Test func pluginJsonWholeWordTrueMatchesDocumentOrder() throws {
    let repoRoot = URL(fileURLWithPath: #filePath)
      .deletingLastPathComponent()
      .deletingLastPathComponent()
      .deletingLastPathComponent()
      .deletingLastPathComponent()
    let pluginJSON = try String(
      contentsOf: repoRoot.appendingPathComponent("utools/plugin.json"),
      encoding: .utf8
    )
    let options = EditorFindEngine.Options(wholeWord: true)
    let matches = EditorFindEngine.findMatches(
      in: pluginJSON,
      query: "true",
      options: options
    )
    #expect(matches.count == 4)
    #expect(matches[2].range.location == 3948)
    #expect(matches[3].range.location == 4412)
    let third = (pluginJSON as NSString).substring(with: matches[2].range)
    let fourth = (pluginJSON as NSString).substring(with: matches[3].range)
    #expect(third.lowercased() == "true")
    #expect(fourth.lowercased() == "true")
    #expect(matches[2].range.location < matches[3].range.location)
  }
}