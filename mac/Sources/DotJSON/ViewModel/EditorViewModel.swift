import Foundation
import Observation
import DotJSONCore

@MainActor
@Observable
final class EditorViewModel: Identifiable {
    let id = UUID()

    /// 从 Finder、拖放或打开面板加载文档时可能产生的业务错误。
    enum DocumentError: Error, LocalizedError, Sendable {
        case nonFileURL
        case unsupportedFileExtension(String)

        var errorDescription: String? {
            switch self {
            case .nonFileURL:
                return "Only local JSON files can be opened."
            case .unsupportedFileExtension(let fileExtension):
                let displayedExtension = fileExtension.isEmpty ? "no extension" : ".\(fileExtension)"
                return "Unsupported \(displayedExtension) file. Supported: .json, .txt, and extensionless files."
            }
        }
    }

    /// Whether the path extension is allowed for open / drop (empty = extensionless).
    static func isAllowedOpenExtension(_ fileExtension: String) -> Bool {
        if fileExtension.isEmpty { return true }
        return fileExtension.caseInsensitiveCompare("json") == .orderedSame
            || fileExtension.caseInsensitiveCompare("txt") == .orderedSame
    }

    /// 导出文件时使用的序列化格式。
    enum ExportFormat: Sendable {
        /// 使用当前缩进选项生成可读 JSON。
        case formatted
        /// 移除无关空白，生成单行 JSON。
        case minified
    }

    /// 树节点编辑失败原因。
    enum NodeEditError: Error, Equatable, LocalizedError, Sendable {
        /// 根节点不可删除。
        case cannotDeleteRoot
        /// 当前没有可编辑的解析树。
        case missingTree
        /// Unwrap 按需求不可执行时的提示（菜单仍可点）。
        case unwrapFailed(String)

        var errorDescription: String? {
            switch self {
            case .cannotDeleteRoot:
                return "The root node cannot be deleted."
            case .missingTree:
                return "There is no valid JSON tree to edit."
            case .unwrapFailed(let message):
                return message
            }
        }
    }

    /// Convert 失败时用于界面提示。
    enum ConvertError: Error, Equatable, LocalizedError, Sendable {
        case failed

        var errorDescription: String? {
            "Conversion failed."
        }
    }

    /// 下一次树同步时按原文 UTF-8 字节数决定默认展开；\`nil\` 表示保留当前展开。
    var pendingDefaultExpansionByteCount: Int? = nil

    /// 每个文档自己的树展开状态（切标签时保留）。
    var treeExpansionState = TreeExpansionState()

    var rawText: String = "" {
        didSet {
            reparse()
            refreshSearchResults(resetActiveIndex: false)
        }
    }
    var treeRoot: JSONNode? = nil
    var errorMessage: String? = nil
    var errorLineNumber: Int = 0
    var indent: JSONFormatter.Indent = .fourSpaces {
        didSet {
            guard indent != oldValue,
                  let formatted = try? JSONFormatter.format(rawText, indent: indent) else {
                return
            }
            rawText = formatted
        }
    }
    var fileURL: URL? = nil
    /// 未命名标签页的序号（0 表示未分配，仅文件标签页或默认值时为 0）。
    var untitledNumber: Int = 0
    /// 用户双击标签页自定义的名称；为空时回退到默认标题。
    var customTitle: String? = nil
    var autoFormatOnPaste = true
    var searchResults: [SearchResult] = []
    var activeSearchIndex: Int = 0
    private(set) var treeSearchMatches: [TreeSearchMatch] = []
    private(set) var activeTreeSearchIndex: Int = 0
    private(set) var treeSearchQuery: String = ""
    private var savedText: String = ""
    private var searchQuery: String = ""
    private var treeGeneration = 0
    private var treeSearchGeneration = 0

    /// 后台索引任务的返回值；generation 用于拒绝旧文档的过期索引。
    private struct TreeIndexBuild: Sendable {
        let generation: Int
        let index: TreeSearchIndex
    }

    /// 当前文档的后台树索引构建任务。
    @ObservationIgnored
    private var treeIndexTask: Task<TreeIndexBuild, Never>?

    var isModified: Bool { rawText != savedText }
    var searchMatchCount: Int { searchResults.count }
    var treeSearchMatchCount: Int { treeSearchMatches.count }
    /// 标签页标题：文件标签页显示文件名，未命名标签页显示 "Untitled N"。
    var documentTitle: String {
        if let customTitle {
            return customTitle
        }
        if let url = fileURL {
            return url.lastPathComponent
        }
        return untitledNumber > 0 ? "Untitled \(untitledNumber)" : "Untitled"
    }
    /// 当前内容是否为可解析的非空 JSON（用于关闭前的二次确认）。
    var hasValidJSONContent: Bool { treeRoot != nil }
    var activeSearchResult: SearchResult? {
        guard searchResults.indices.contains(activeSearchIndex) else { return nil }
        return searchResults[activeSearchIndex]
    }
    var activeTreeSearchMatch: TreeSearchMatch? {
        guard treeSearchMatches.indices.contains(activeTreeSearchIndex) else { return nil }
        return treeSearchMatches[activeTreeSearchIndex]
    }

    /// 取消后台索引任务，在标签页关闭时调用。
    func cancelBackgroundTasks() {
        treeIndexTask?.cancel()
        treeIndexTask = nil
    }

    // MARK: - Actions
    /// 设置标签页的自定义显示名称；空字符串会清除自定义名称，恢复默认标题。
    ///
    /// - Parameter title: 自定义标题（首尾空白会被裁剪）。
    func rename(to title: String) {
        let trimmed = title.trimmingCharacters(in: .whitespacesAndNewlines)
        customTitle = trimmed.isEmpty ? nil : trimmed
    }

    func format() {
        guard let f = try? formattedOrRepaired(rawText) else { return }
        rawText = f
    }
    func minify() {
        guard let c = try? minifiedOrRepaired(rawText) else { return }
        rawText = c
    }
    /// 将当前内容转为 Python repr 风格（None/True/False、单引号字符串）。
    ///
    /// 输入为标准 JSON 或可修复的 Python 风格文本；无法解析时保持原内容不变。
    func toPythonLiteral() {
        guard let node = parseOrRepair() else { return }
        rawText = PythonLiteralSerializer.serialize(node, indent: indent.rawValue)
    }
    /// 将当前内容转为标准 JSON（自动修复 None/True/False、单引号等 Python 风格）。
    ///
    /// 输入无法解析或修复时保持原内容不变。
    func toStandardJSON() {
        guard let formatted = try? formattedOrRepaired(rawText) else { return }
        rawText = formatted
    }
    func clear() {
        treeSearchQuery = ""
        treeSearchMatches = []
        activeTreeSearchIndex = 0
        pendingDefaultExpansionByteCount = 0
        treeExpansionState = TreeExpansionState()
        rawText = ""; treeRoot = nil; errorMessage = nil; errorLineNumber = 0
        fileURL = nil; savedText = ""; searchQuery = ""; searchResults = []; activeSearchIndex = 0
    }
    func pasteAndFormat(_ text: String) {
        guard !text.isEmpty else { return }
        // 整份粘贴：按自动格式化之前的原文字节数决定默认展开。
        pendingDefaultExpansionByteCount = text.utf8.count
        if autoFormatOnPaste, let f = try? formattedOrRepaired(text) {
            rawText = f
        } else {
            rawText = text
        }
    }

    /// 删除指定树节点及其全部子内容，并按当前缩进写回左侧文本。
    ///
    /// - Parameter nodeID: 要删除的节点身份；根节点会被拒绝。
    /// - Throws: `NodeEditError` 或路径遍历失败时的底层错误。
    func deleteNode(at nodeID: TreeNodeID) throws {
        guard nodeID != .root else {
            throw NodeEditError.cannotDeleteRoot
        }
        guard let treeRoot else {
            throw NodeEditError.missingTree
        }
        let path = JSONPath(nodeID.components.map { component in
            switch component {
            case .key(let key):
                return JSONPathComponent.key(key)
            case .index(let index):
                return JSONPathComponent.index(index)
            }
        })
        let updated = try treeRoot.removing(at: path)
        rawText = try JSONFormatter.format(updated, indent: indent)
    }

    /// 剔除本节点但保留子节点（v1.1.8 Unwrap Node）。
    ///
    /// 不能执行时仍抛错供界面提示，不修改正文。
    func unwrapNode(at nodeID: TreeNodeID) throws {
        guard let treeRoot else {
            throw NodeEditError.missingTree
        }
        let path = JSONPath(nodeID.components.map { component in
            switch component {
            case .key(let key):
                return JSONPathComponent.key(key)
            case .index(let index):
                return JSONPathComponent.index(index)
            }
        })
        switch treeRoot.unwrapping(at: path) {
        case .success(let updated):
            rawText = try JSONFormatter.format(updated, indent: indent)
        case .failure(let failure):
            throw NodeEditError.unwrapFailed(failure.errorDescription ?? "Unwrap failed.")
        }
    }

    /// 消费并返回待应用的默认展开字节数；无待处理时返回 \`nil\`。
    func consumePendingDefaultExpansionByteCount() -> Int? {
        let value = pendingDefaultExpansionByteCount
        pendingDefaultExpansionByteCount = nil
        return value
    }

    /// 将当前 JSON 转为 YAML 文本；失败时抛错，不改写 `rawText`。
    func serializedYAML() throws -> String {
        guard let node = parseOrRepair() else { throw ConvertError.failed }
        return YAMLSerializer.serialize(node, indent: indent.rawValue)
    }

    /// 将当前 JSON 转为 TOML 文本；失败时抛错，不改写 `rawText`。
    func serializedTOML() throws -> String {
        guard let node = parseOrRepair() else { throw ConvertError.failed }
        return try TOMLSerializer.serialize(node)
    }

    /// 将当前 JSON 转为 XML 文本；失败时抛错，不改写 `rawText`。
    func serializedXML() throws -> String {
        guard let node = parseOrRepair() else { throw ConvertError.failed }
        return try XMLSerializer.serialize(node, indent: indent.rawValue)
    }

    // MARK: - Search
    func search(_ query: String) {
        searchQuery = query
        refreshSearchResults(resetActiveIndex: true)
    }
    func nextSearchResult() {
        guard !searchResults.isEmpty else { return }
        activeSearchIndex = (activeSearchIndex + 1) % searchResults.count
    }
    func prevSearchResult() {
        guard !searchResults.isEmpty else { return }
        activeSearchIndex = activeSearchIndex == 0 ? searchResults.count - 1 : activeSearchIndex - 1
    }

    @discardableResult
    func searchTree(_ query: String) -> Task<Void, Never>? {
        treeSearchQuery = query
        treeSearchGeneration += 1
        let requestedSearchGeneration = treeSearchGeneration

        guard !query.isEmpty else {
            treeSearchMatches = []
            activeTreeSearchIndex = 0
            return nil
        }
        guard let treeIndexTask else {
            treeSearchMatches = []
            activeTreeSearchIndex = 0
            return nil
        }

        let requestedTreeGeneration = treeGeneration
        return Task { [weak self] in
            await self?.performTreeSearch(
                query: query,
                requestedTreeGeneration: requestedTreeGeneration,
                requestedSearchGeneration: requestedSearchGeneration,
                treeIndexTask: treeIndexTask
            )
        }
    }

    private func performTreeSearch(
        query: String,
        requestedTreeGeneration: Int,
        requestedSearchGeneration: Int,
        treeIndexTask: Task<TreeIndexBuild, Never>
    ) async {
        let build = await treeIndexTask.value
        guard requestedTreeGeneration == treeGeneration,
              build.generation == treeGeneration,
              requestedSearchGeneration == treeSearchGeneration,
              query == treeSearchQuery else {
            return
        }

        let matches = await Task.detached(priority: .userInitiated) {
            build.index.matches(query: query)
        }.value
        guard requestedTreeGeneration == treeGeneration,
              build.generation == treeGeneration,
              requestedSearchGeneration == treeSearchGeneration,
              query == treeSearchQuery else {
            return
        }

        treeSearchMatches = matches
        activeTreeSearchIndex = 0
    }

    func nextTreeSearchResult() {
        guard !treeSearchMatches.isEmpty else { return }
        activeTreeSearchIndex = (activeTreeSearchIndex + 1) % treeSearchMatches.count
    }

    func prevTreeSearchResult() {
        guard !treeSearchMatches.isEmpty else { return }
        activeTreeSearchIndex = activeTreeSearchIndex == 0
            ? treeSearchMatches.count - 1
            : activeTreeSearchIndex - 1
    }

    // MARK: - File
    func loadDocument(from url: URL, formatOnOpen: Bool = true) throws {
        guard url.isFileURL else { throw DocumentError.nonFileURL }
        let fileExtension = url.pathExtension
        guard Self.isAllowedOpenExtension(fileExtension) else {
            throw DocumentError.unsupportedFileExtension(fileExtension)
        }
        try load(from: url)
        if formatOnOpen {
            applyFormatOnOpen()
        }
    }

    /// Format/repair after load; disk snapshot stays in `savedText` so formatting marks the tab dirty when it changes text.
    func applyFormatOnOpen() {
        let diskText = savedText
        if let formatted = try? formattedOrRepaired(diskText) {
            // 保留磁盘文件的尾随换行，避免「打开即格式化」后保存时清掉它。
            rawText = diskText.hasSuffix("\n") && !formatted.hasSuffix("\n") ? formatted + "\n" : formatted
        }
    }

    func load(from url: URL) throws {
        let text = try String(contentsOf: url, encoding: .utf8)
        // 新打开：按自动格式化之前的原文字节数判断大 JSON。
        pendingDefaultExpansionByteCount = text.utf8.count
        rawText = text; fileURL = url; savedText = text
    }
    func save(to url: URL) throws {
        try rawText.write(to: url, atomically: true, encoding: .utf8)
        fileURL = url; savedText = rawText
    }

    func export(to url: URL, format: ExportFormat) throws {
        let output: String
        switch format {
        case .formatted:
            output = try JSONFormatter.format(rawText, indent: indent)
        case .minified:
            output = try JSONFormatter.minify(rawText)
        }
        // 原文以换行结尾时导出也补一个，保持与源文件一致。
        let text = rawText.hasSuffix("\n") && !output.hasSuffix("\n") ? output + "\n" : output
        try text.write(to: url, atomically: true, encoding: .utf8)
    }

    func reportFileError(_ error: any Error) {
        errorMessage = error.localizedDescription
        errorLineNumber = 0
    }

    /// 用户手动关闭底部错误条时清除提示，不修改正文。
    func dismissErrorMessage() {
        errorMessage = nil
        errorLineNumber = 0
    }

    /// 由 Diff 等外部流程写入内容并标记为未保存。
    func applyExternalContent(_ text: String) {
        pendingDefaultExpansionByteCount = text.utf8.count
        rawText = text
    }

    /// Diff 或外部流程已把 `rawText` 写入磁盘后，对齐保存基线。
    func acknowledgePersistedToDisk() {
        savedText = rawText
    }

    // MARK: - Private
    private func refreshSearchResults(resetActiveIndex: Bool) {
        searchResults = []
        if resetActiveIndex { activeSearchIndex = 0 }
        guard !searchQuery.isEmpty else {
            activeSearchIndex = 0
            return
        }

        var start = rawText.startIndex
        while let range = rawText[start...].range(of: searchQuery) {
            let location = lineAndColumn(for: range.lowerBound)
            let nsRange = NSRange(range, in: rawText)
            let line = lineText(containing: range.lowerBound)
            searchResults.append(SearchResult(
                lineNumber: location.line,
                column: location.column,
                matchedText: searchQuery,
                isKey: isKeyMatch(line: line, pos: location.column - 1),
                range: nsRange
            ))
            start = range.upperBound
        }

        guard !searchResults.isEmpty else {
            activeSearchIndex = 0
            return
        }
        activeSearchIndex = min(activeSearchIndex, searchResults.count - 1)
    }

    private func lineAndColumn(for index: String.Index) -> (line: Int, column: Int) {
        let prefix = rawText[..<index]
        let line = prefix.reduce(1) { count, character in
            character.isNewline ? count + 1 : count
        }
        let lineStart = prefix.lastIndex(where: \.isNewline).map {
            rawText.index(after: $0)
        } ?? rawText.startIndex
        return (line, rawText.distance(from: lineStart, to: index) + 1)
    }

    private func lineText(containing index: String.Index) -> String {
        let lineStart = rawText[..<index].lastIndex(where: \.isNewline).map {
            rawText.index(after: $0)
        } ?? rawText.startIndex
        let lineEnd = rawText[index...].firstIndex(where: \.isNewline) ?? rawText.endIndex
        return String(rawText[lineStart..<lineEnd])
    }

    private func isKeyMatch(line: String, pos: Int) -> Bool {
        for (i, ch) in line.enumerated() {
            if i >= pos { break }
            if ch == ":" {
                var inStr = false
                for (j, c) in line.enumerated() where j < i {
                    if c == "\"" { inStr.toggle() }
                }
                if !inStr { return false }
            }
        }
        return true
    }

    private func reparse() {
        guard !rawText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            treeRoot = nil
            errorMessage = nil
            errorLineNumber = 0
            scheduleTreeSearchIndex(for: nil)
            return
        }
        do {
            let parsedRoot = try JSONParser.parse(rawText)
            applyParsed(parsedRoot)
        } catch {
            // 直接解析失败时尝试 Python 风格修复；修复成功则按修复后的结构显示，
            // 让 None/True/False、单引号等内容仍能在右侧树中浏览，而不是报错。
            if let repaired = try? JSONRepairer.repair(rawText),
               let repairedRoot = try? JSONParser.parse(repaired) {
                applyParsed(repairedRoot)
                return
            }
            treeRoot = nil
            errorMessage = error.localizedDescription
            errorLineNumber = parseErrorLine(from: error)
            scheduleTreeSearchIndex(for: nil)
        }
    }

    /// 应用一次成功解析的结果，并清理错误状态。
    ///
    /// - Parameter root: 解析出的 JSON 树。
    private func applyParsed(_ root: JSONNode) {
        treeRoot = root
        errorMessage = nil
        errorLineNumber = 0
        scheduleTreeSearchIndex(for: root)
    }

    /// 解析当前文本；标准 JSON 解析失败时先修复 Python 风格再解析。
    ///
    /// - Returns: 解析出的 JSON 树；无法解析或修复时返回 `nil`。
    private func parseOrRepair() -> JSONNode? {
        if let node = try? JSONParser.parse(rawText) {
            return node
        }
        guard let repaired = try? JSONRepairer.repair(rawText),
              let node = try? JSONParser.parse(repaired) else {
            return nil
        }
        return node
    }

    private func scheduleTreeSearchIndex(for root: JSONNode?) {
        treeGeneration += 1
        let requestedTreeGeneration = treeGeneration
        treeSearchGeneration += 1
        treeSearchMatches = []
        activeTreeSearchIndex = 0
        treeIndexTask?.cancel()
        treeIndexTask = nil

        guard let root else { return }
        treeIndexTask = Task.detached(priority: .userInitiated) {
            TreeIndexBuild(
                generation: requestedTreeGeneration,
                index: TreeSearchIndex(root: root)
            )
        }

        let pendingQuery = treeSearchQuery
        if !pendingQuery.isEmpty {
            searchTree(pendingQuery)
        }
    }

    private func formattedOrRepaired(_ text: String) throws -> String {
        if let formatted = try? JSONFormatter.format(text, indent: indent) {
            return formatted
        }
        let repaired = try JSONRepairer.repair(text)
        return try JSONFormatter.format(repaired, indent: indent)
    }

    private func minifiedOrRepaired(_ text: String) throws -> String {
        if let minified = try? JSONFormatter.minify(text) {
            return minified
        }
        let repaired = try JSONRepairer.repair(text)
        return try JSONFormatter.minify(repaired)
    }

    private func parseErrorLine(from error: JSONParser.ParseError) -> Int {
        guard let byteOffset = error.byteOffset else { return 1 }
        let safeOffset = min(max(byteOffset, 0), rawText.utf8.count)
        return rawText.utf8.prefix(safeOffset).reduce(into: 1) { line, byte in
            if byte == 0x0A { line += 1 }
        }
    }
}
