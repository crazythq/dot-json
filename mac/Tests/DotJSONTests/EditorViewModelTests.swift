import DotJSONCore
import Testing
import Foundation
@testable import DotJSON

@MainActor
struct EditorViewModelTests {

    // MARK: - Basic State
    @Test func initialStateIsEmpty() {
        let vm = EditorViewModel()
        #expect(vm.rawText.isEmpty)
        #expect(vm.treeRoot == nil)
        #expect(vm.errorMessage == nil)
        #expect(vm.indent == .fourSpaces)
    }
    @Test func parseValidJSON() {
        let vm = EditorViewModel()
        vm.rawText = #"{"name":"Alice","age":30}"#
        #expect(vm.treeRoot != nil)
        if let root = vm.treeRoot, case .object(let pairs) = root {
            #expect(pairs.count == 2)
        } else { Issue.record("Expected object") }
    }
    @Test func parseInvalidJSON() {
        let vm = EditorViewModel()
        vm.rawText = "{bad"
        #expect(vm.treeRoot == nil)
        #expect(vm.errorMessage != nil)
    }
    @Test func formatJSON() {
        let vm = EditorViewModel()
        vm.rawText = #"{"b":2,"a":1}"#
        vm.format()
        #expect(vm.rawText.contains("\n"))
    }

    @Test func formatRepairsPythonStyleObject() {
        let vm = EditorViewModel()
        vm.rawText = """
        {
          'visible123': True
        }
        """

        vm.format()

        #expect(vm.rawText == """
        {
            "visible123": true
        }
        """)
        #expect(vm.errorMessage == nil)
    }

    @Test func formatRepairsEqualsObject() {
        let vm = EditorViewModel()
        vm.rawText = "{fileName=12.1签字单.zip, sessionName=null, msgSender=9000001632669}"

        vm.format()

        #expect(vm.errorMessage == nil)
        #expect(vm.rawText == """
        {
            "fileName": "12.1签字单.zip",
            "msgSender": "9000001632669",
            "sessionName": null
        }
        """)
    }

    @Test func formatRejectsUnquotedKeysInsteadOfGuessing() {
        let vm = EditorViewModel()
        let input = """
        {
          visible123: True,
          "alreadyJson": true
        }
        """
        vm.rawText = input

        vm.format()

        #expect(vm.rawText == input)
        #expect(vm.errorMessage != nil)
    }
    @Test func minifyJSON() {
        let vm = EditorViewModel()
        vm.rawText = "{\n  \"a\": 1\n}"
        vm.minify()
        #expect(!vm.rawText.contains("\n"))
    }

    @Test func minifyRepairsPythonStyleObject() {
        let vm = EditorViewModel()
        vm.rawText = "{'visible123': True}"

        vm.minify()

        #expect(vm.rawText == #"{"visible123":true}"#)
        #expect(vm.errorMessage == nil)
    }
    @Test func clearResetsState() {
        let vm = EditorViewModel()
        vm.rawText = #"{"x":1}"#
        vm.clear()
        #expect(vm.rawText.isEmpty)
        #expect(vm.treeRoot == nil)
    }
    @Test func changeIndentOption() {
        let vm = EditorViewModel()
        vm.indent = .twoSpaces
        vm.rawText = #"{"a":1}"#
        vm.format()
        #expect(vm.rawText.contains("  "))
    }

    @Test func changingIndentReformatsValidDocumentImmediately() {
        let vm = EditorViewModel()
        vm.rawText = #"{"outer":{"value":1}}"#
        vm.format()

        vm.indent = .twoSpaces

        let lines = vm.rawText.components(separatedBy: .newlines)
        #expect(lines[1].hasPrefix("  \"outer\""))
        #expect(lines[2].hasPrefix("    \"value\""))
    }

    // MARK: - File
    @Test func loadFromFileURL() throws {
        let vm = EditorViewModel()
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("t_load.json")
        try #"{"h":"w"}"#.write(to: url, atomically: true, encoding: .utf8)
        defer { try? FileManager.default.removeItem(at: url) }
        try vm.load(from: url)
        #expect(vm.rawText.contains("h"))
        #expect(vm.fileURL == url)
    }

    @Test func loadDocumentAcceptsJSONExtensionCaseInsensitively() throws {
        let vm = EditorViewModel()
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("t_load_uppercase.JSON")
        try #"{"ok":true}"#.write(to: url, atomically: true, encoding: .utf8)
        defer { try? FileManager.default.removeItem(at: url) }

        try vm.loadDocument(from: url)

        #expect(vm.fileURL == url)
        #expect(vm.treeRoot != nil)
    }

    @Test func loadDocumentRejectsUnsupportedFileWithoutReplacingCurrentDocument() throws {
        let vm = EditorViewModel()
        vm.rawText = #"{"original":true}"#
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("unsupported.xml")
        try #"{"replacement":true}"#.write(to: url, atomically: true, encoding: .utf8)
        defer { try? FileManager.default.removeItem(at: url) }

        #expect(throws: EditorViewModel.DocumentError.self) {
            try vm.loadDocument(from: url)
        }
        #expect(vm.rawText == #"{"original":true}"#)
        #expect(vm.fileURL == nil)
    }

    @Test func loadDocumentAcceptsTxtExtension() throws {
        let vm = EditorViewModel()
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("payload.txt")
        try #"{"from":"txt"}"#.write(to: url, atomically: true, encoding: .utf8)
        defer { try? FileManager.default.removeItem(at: url) }

        try vm.loadDocument(from: url)

        #expect(vm.fileURL == url)
        #expect(vm.treeRoot != nil)
    }

    @Test func loadDocumentAcceptsExtensionlessFile() throws {
        let vm = EditorViewModel()
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("extensionless_payload")
        try #"{"no":"extension"}"#.write(to: url, atomically: true, encoding: .utf8)
        defer { try? FileManager.default.removeItem(at: url) }

        try vm.loadDocument(from: url)

        #expect(vm.fileURL == url)
        #expect(vm.treeRoot != nil)
    }

    @Test func isAllowedOpenExtensionAllowsJsonTxtAndExtensionless() {
        #expect(EditorViewModel.isAllowedOpenExtension(""))
        #expect(EditorViewModel.isAllowedOpenExtension("json"))
        #expect(EditorViewModel.isAllowedOpenExtension("JSON"))
        #expect(EditorViewModel.isAllowedOpenExtension("txt"))
        #expect(!EditorViewModel.isAllowedOpenExtension("xml"))
    }

    @Test func loadDocumentMarksDirtyWhenFormattingChangesText() throws {
        let vm = EditorViewModel()
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("t_format_dirty.json")
        try "{'a':1,'b':2}".write(to: url, atomically: true, encoding: .utf8)
        defer { try? FileManager.default.removeItem(at: url) }

        try vm.loadDocument(from: url)

        #expect(vm.isModified)
        #expect(vm.treeRoot != nil)
    }

    @Test func loadDocumentStaysCleanWhenFormattingMatchesDisk() throws {
        let vm = EditorViewModel()
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("t_format_clean.json")
        let disk = try JSONFormatter.format(#"{"a":1,"b":2}"#, indent: .fourSpaces)
        try disk.write(to: url, atomically: true, encoding: .utf8)
        defer { try? FileManager.default.removeItem(at: url) }

        try vm.loadDocument(from: url)

        #expect(!vm.isModified)
        #expect(vm.rawText == disk)
    }
    @Test func saveToFileURL() throws {
        let vm = EditorViewModel()
        vm.rawText = #"{"s":true}"#
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("t_save.json")
        defer { try? FileManager.default.removeItem(at: url) }
        try vm.save(to: url)
        #expect(try String(contentsOf: url).contains("s"))
    }

    @Test func exportFormattedWritesSelectedIndentWithoutChangingDocumentURL() throws {
        let vm = EditorViewModel()
        vm.indent = .twoSpaces
        vm.rawText = #"{"b":2,"a":1}"#
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("t_export_formatted.json")
        defer { try? FileManager.default.removeItem(at: url) }

        try vm.export(to: url, format: .formatted)

        let output = try String(contentsOf: url, encoding: .utf8)
        #expect(output.contains("\n  \"a\""))
        #expect(vm.fileURL == nil)
    }

    @Test func exportMinifiedWritesSingleLineWithoutChangingEditorText() throws {
        let vm = EditorViewModel()
        vm.rawText = "{\n    \"a\": 1\n}"
        let originalText = vm.rawText
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("t_export_minified.json")
        defer { try? FileManager.default.removeItem(at: url) }

        try vm.export(to: url, format: .minified)

        let output = try String(contentsOf: url, encoding: .utf8)
        #expect(!output.contains("\n"))
        #expect(vm.rawText == originalText)
    }
    @Test func isModifiedAfterTextChange() throws {
        let vm = EditorViewModel()
        vm.rawText = "{}"
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("t_mod.json")
        defer { try? FileManager.default.removeItem(at: url) }
        try vm.save(to: url)
        #expect(vm.isModified == false)
        vm.rawText = #"{"x":1}"#
        #expect(vm.isModified == true)
    }

    // MARK: - Error
    @Test func errorLineNumberForBadJSON() {
        let vm = EditorViewModel()
        vm.rawText = "{\n  \"a\": bad\n"
        #expect(vm.errorLineNumber > 0)
    }

    @Test func errorLineNumberPointsToInvalidSecondLine() {
        let vm = EditorViewModel()

        vm.rawText = "{\n  \"a\": bad\n}"

        #expect(vm.errorLineNumber == 2)
    }

    @Test func errorLineNumberCountsUnicodeCharactersBeforeFailure() {
        let vm = EditorViewModel()

        vm.rawText = "{\n  \"名称\": \"测试\",\n  \"value\": invalid\n}"

        #expect(vm.errorLineNumber == 3)
    }

    @Test func reportedFileErrorIsVisibleWithoutFakeLineNumber() {
        let vm = EditorViewModel()
        let error = NSError(
            domain: NSCocoaErrorDomain,
            code: CocoaError.fileReadNoSuchFile.rawValue,
            userInfo: [NSLocalizedDescriptionKey: "测试文件不存在"]
        )

        vm.reportFileError(error)

        #expect(vm.errorMessage == "测试文件不存在")
        #expect(vm.errorLineNumber == 0)
    }
    @Test func documentTitleShowsFilename() {
        let vm = EditorViewModel()
        vm.fileURL = URL(fileURLWithPath: "/test/data.json")
        #expect(vm.documentTitle == "data.json")
    }
    @Test func untitledTabTitleIncludesNumberWhenAssigned() {
        let vm = EditorViewModel()
        vm.untitledNumber = 2
        #expect(vm.documentTitle == "Untitled 2")
    }
    @Test func untitledTabTitleFallsBackToPlainUntitled() {
        let vm = EditorViewModel()
        #expect(vm.documentTitle == "Untitled")
    }
    @Test func filenameTakesPrecedenceOverUntitledNumber() {
        let vm = EditorViewModel()
        vm.untitledNumber = 5
        vm.fileURL = URL(fileURLWithPath: "/test/data.json")
        #expect(vm.documentTitle == "data.json")
    }
    @Test func hasValidJSONContentReflectsParseState() {
        let vm = EditorViewModel()
        #expect(!vm.hasValidJSONContent)
        vm.rawText = "{bad"
        #expect(!vm.hasValidJSONContent)
        vm.rawText = #"{"k":1}"#
        #expect(vm.hasValidJSONContent)
    }
    @Test func renameSetsCustomTitle() {
        let vm = EditorViewModel()
        vm.rename(to: "我的配置")
        #expect(vm.documentTitle == "我的配置")
    }
    @Test func renameTrimsWhitespace() {
        let vm = EditorViewModel()
        vm.rename(to: "  配置  ")
        #expect(vm.documentTitle == "配置")
    }
    @Test func renameWithEmptyStringRevertsToDefaultTitle() {
        let vm = EditorViewModel()
        vm.untitledNumber = 3
        vm.rename(to: "自定义")
        #expect(vm.documentTitle == "自定义")
        vm.rename(to: "   ")
        #expect(vm.documentTitle == "Untitled 3")
    }
    @Test func renameOverridesFilenameButKeepsFileURL() throws {
        let vm = EditorViewModel()
        let url = FileManager.default.temporaryDirectory
            .appendingPathComponent("t_rename.json")
        defer { try? FileManager.default.removeItem(at: url) }
        try #"{"k":1}"#.write(to: url, atomically: true, encoding: .utf8)
        try vm.load(from: url)

        vm.rename(to: "业务配置")

        #expect(vm.documentTitle == "业务配置")
        #expect(vm.fileURL == url)
        #expect(!vm.isModified)
    }

    // MARK: - Python / 标准 JSON 互转

    /// 标准 JSON 可转为 Python repr 风格，且右侧树仍正常解析显示。
    @Test func toPythonLiteralConvertsStandardJSONToPythonStyle() {
        let vm = EditorViewModel()
        vm.rawText = #"{"a": null, "b": true, "c": false, "d": "x"}"#

        vm.toPythonLiteral()

        #expect(vm.rawText.contains("None"))
        #expect(vm.rawText.contains("True"))
        #expect(vm.rawText.contains("False"))
        #expect(vm.rawText.contains("'x'"))
        #expect(vm.treeRoot != nil)
        #expect(vm.errorMessage == nil)
    }

    /// Python 风格文本可转回标准 JSON，None/True/False 自动修复。
    @Test func toStandardJSONConvertsPythonStyleToStandardJSON() {
        let vm = EditorViewModel()
        vm.rawText = "{'visible123': True, 'missing': None,}"

        vm.toStandardJSON()

        #expect(vm.rawText == """
        {
            "missing": null,
            "visible123": true
        }
        """)
        #expect(vm.errorMessage == nil)
    }

    /// Python 风格内容（单引号、None/True/False）在编辑时直接可解析，不显示错误。
    @Test func pythonStyleContentDisplaysTreeWithoutError() {
        let vm = EditorViewModel()
        vm.rawText = "{'visible123': True, 'missing': None}"

        #expect(vm.treeRoot != nil)
        #expect(vm.errorMessage == nil)
    }

    /// 无法解析或修复的内容在转换时保持不变。
    @Test func toPythonLiteralKeepsInvalidTextUnchanged() {
        let vm = EditorViewModel()
        let input = "{bad"
        vm.rawText = input

        vm.toPythonLiteral()

        #expect(vm.rawText == input)
    }

    // MARK: - Paste
    @Test func pasteValidJSONAutoFormats() {
        let vm = EditorViewModel()
        vm.pasteAndFormat(#"{"b":2,"a":1}"#)
        #expect(vm.rawText.contains("\n"))
    }
    @Test func pastePythonStyleObjectAutoRepairsAndFormats() {
        let vm = EditorViewModel()

        vm.pasteAndFormat("{'visible123': True, 'missing': None,}")

        #expect(vm.rawText == """
        {
            "missing": null,
            "visible123": true
        }
        """)
        #expect(vm.errorMessage == nil)
    }
    @Test func pasteInvalidJSONPreservesRaw() {
        let vm = EditorViewModel()
        vm.pasteAndFormat("not json")
        #expect(vm.rawText == "not json")
    }
    @Test func pasteEmptyStringDoesNothing() {
        let vm = EditorViewModel()
        vm.rawText = "original"
        vm.pasteAndFormat("")
        #expect(vm.rawText == "original")
    }
    @Test func autoFormatOnPasteEnabledByDefault() {
        #expect(EditorViewModel().autoFormatOnPaste == true)
    }

    // MARK: - Delete Node

    @Test func deleteObjectKeyUpdatesRawText() throws {
        let vm = EditorViewModel()
        vm.rawText = #"{"a":1,"b":{"nested":true}}"#

        try vm.deleteNode(at: TreeNodeID(components: [.key("b")]))

        #expect(vm.rawText == """
        {
            "a": 1
        }
        """)
        #expect(vm.treeRoot != nil)
        #expect(vm.isModified)
    }

    @Test func deleteArrayElementUpdatesRawText() throws {
        let vm = EditorViewModel()
        vm.rawText = #"[1,{"x":2},3]"#

        try vm.deleteNode(at: TreeNodeID(components: [.index(1)]))

        #expect(vm.rawText == """
        [
            1,
            3
        ]
        """)
    }

    @Test func deleteRootThrowsAndLeavesContentUnchanged() {
        let vm = EditorViewModel()
        vm.rawText = #"{"keep":true}"#
        let before = vm.rawText

        #expect(throws: EditorViewModel.NodeEditError.cannotDeleteRoot) {
            try vm.deleteNode(at: .root)
        }
        #expect(vm.rawText == before)
    }

    @Test func deleteNestedPathUpdatesRawText() throws {
        let vm = EditorViewModel()
        vm.rawText = #"{"outer":{"inner":{"gone":1},"keep":2}}"#

        try vm.deleteNode(at: TreeNodeID(components: [.key("outer"), .key("inner")]))

        #expect(vm.rawText == """
        {
            "outer": {
                "keep": 2
            }
        }
        """)
    }

    @Test func deletePreservesSiblingBranches() throws {
        let vm = EditorViewModel()
        vm.rawText = #"{"a":{"x":1},"b":{"y":2}}"#

        try vm.deleteNode(at: TreeNodeID(components: [.key("a")]))

        #expect(vm.rawText.contains(#""b""#))
        #expect(vm.rawText.contains(#""y""#))
        #expect(!vm.rawText.contains(#""a""#))
        #expect(!vm.rawText.contains(#""x""#))
    }

    @Test func deleteWithoutTreeThrowsMissingTree() {
        let vm = EditorViewModel()

        #expect(throws: EditorViewModel.NodeEditError.missingTree) {
            try vm.deleteNode(at: TreeNodeID(components: [.key("a")]))
        }
    }
}
