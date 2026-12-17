import Foundation
import Testing
@testable import DotJSON

struct DocumentPasteExpansionTests {
    @Test func emptyDocumentIsFullReplacement() {
        #expect(
            DocumentPasteExpansion.isFullDocumentReplacement(
                documentLength: 0,
                selectedRange: NSRange(location: 0, length: 0)
            )
        )
    }

    @Test func selectionCoveringAllIsFullReplacement() {
        #expect(
            DocumentPasteExpansion.isFullDocumentReplacement(
                documentLength: 5,
                selectedRange: NSRange(location: 0, length: 5)
            )
        )
    }

    @Test func partialSelectionIsNotFullReplacement() {
        #expect(
            !DocumentPasteExpansion.isFullDocumentReplacement(
                documentLength: 5,
                selectedRange: NSRange(location: 1, length: 2)
            )
        )
        #expect(
            !DocumentPasteExpansion.isFullDocumentReplacement(
                documentLength: 5,
                selectedRange: NSRange(location: 5, length: 0)
            )
        )
    }
}
