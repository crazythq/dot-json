/**
 * 判断编辑器粘贴是否整份替换正文（纯逻辑，可测）。
 */
(function (global) {
  "use strict";

  /**
   * @param {string} documentText
   * @param {number} selectionStart
   * @param {number} selectionEnd
   * @returns {boolean}
   */
  function isFullDocumentPaste(documentText, selectionStart, selectionEnd) {
    const text = documentText == null ? "" : String(documentText);
    if (!text) return true;
    const start = Number(selectionStart) || 0;
    const end = Number(selectionEnd) || 0;
    return start === 0 && end === text.length;
  }

  global.DotJSONPasteExpansion = { isFullDocumentPaste: isFullDocumentPaste };
})(typeof window !== "undefined" ? window : globalThis);
