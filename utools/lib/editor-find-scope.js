/**
 * 编辑框「在选定内容中查找」钉住的选区：替换改变长度后同步调整范围端点。
 */
(function (global) {
  "use strict";

  /**
   * @param {{ start: number, end: number }|null} scope
   * @param {number} editStart
   * @param {number} editEnd 被替换片段的结束偏移（不含）
   * @param {number} replacementLength
   * @returns {{ start: number, end: number }|null}
   */
  function adjustScopeForReplacement(scope, editStart, editEnd, replacementLength) {
    if (!scope || scope.end <= scope.start) return scope;
    const oldLen = editEnd - editStart;
    const delta = replacementLength - oldLen;
    if (delta === 0) return scope;

    const pinStart = scope.start;
    const pinEnd = scope.end;

    if (editEnd <= pinStart) {
      return { start: pinStart + delta, end: pinEnd + delta };
    }
    if (editStart >= pinEnd) {
      return scope;
    }

    let newStart = pinStart;
    let newEnd = pinEnd + delta;
    if (editStart < pinStart) {
      newStart = editStart + replacementLength;
    }
    if (newEnd < newStart) newEnd = newStart;
    return { start: newStart, end: newEnd };
  }

  global.DotJSONEditorFindScope = {
    adjustScopeForReplacement: adjustScopeForReplacement,
  };
})(typeof globalThis !== "undefined" ? globalThis : window);