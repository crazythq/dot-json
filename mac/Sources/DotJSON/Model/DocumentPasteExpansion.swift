import Foundation

/// 判断粘贴是否整份替换当前文档正文（v1.1.8）。
enum DocumentPasteExpansion {
    /// - Parameters:
    ///   - documentLength: 当前正文 UTF-16 长度（与 `NSRange` / `NSString` 一致）。
    ///   - selectedRange: 粘贴时的选区。
    /// - Returns: 空文档，或选区覆盖全文时为 `true`。
    static func isFullDocumentReplacement(
        documentLength: Int,
        selectedRange: NSRange
    ) -> Bool {
        if documentLength <= 0 { return true }
        return selectedRange.location == 0 && selectedRange.length == documentLength
    }
}
