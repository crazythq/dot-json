/**
 * VS Code / Mac 风格查找历史（纯逻辑，可测）。
 * - push：记下非空查找词；重复词移到末尾
 * - step(-1)/↑：更早；step(+1)/↓：更新；越过最新回到“当前草稿”
 */
(function (global) {
  "use strict";

  function createFindHistory(maxSize) {
    const max = Math.max(1, maxSize || 30);
    /** @type {string[]} */
    let items = [];
    /** @type {number|null} null = 正在编辑草稿，不在历史游标上 */
    let cursor = null;
    /** 进入历史翻看前的草稿，↓ 越过最新时恢复 */
    let draft = "";

    function push(query) {
      const q = query == null ? "" : String(query);
      if (!q) return;
      items = items.filter(function (x) { return x !== q; });
      items.push(q);
      if (items.length > max) items = items.slice(items.length - max);
      cursor = null;
      draft = "";
    }

    /**
     * @param {number} delta -1 更早，+1 更新
     * @param {string} currentValue 当前输入框内容
     * @returns {{ value: string, cursor: number|null }}
     */
    function step(delta, currentValue) {
      if (!items.length) {
        return { value: currentValue == null ? "" : String(currentValue), cursor: null };
      }
      if (cursor == null) {
        draft = currentValue == null ? "" : String(currentValue);
        if (delta < 0) {
          cursor = items.length - 1;
        } else {
          // ↓ 从草稿进入：去到最早一条（与 Mac stepHistory 在 nil 时 delta>0 取 0 一致）
          cursor = 0;
        }
      } else {
        const next = cursor + delta;
        if (next < 0) {
          cursor = 0;
        } else if (next >= items.length) {
          cursor = null;
          return { value: draft, cursor: null };
        } else {
          cursor = next;
        }
      }
      return { value: items[cursor], cursor: cursor };
    }

    function snapshot() {
      return { items: items.slice(), cursor: cursor, draft: draft };
    }

    function reset() {
      items = [];
      cursor = null;
      draft = "";
    }

    return { push: push, step: step, snapshot: snapshot, reset: reset };
  }

  global.DotJSONFindHistory = { createFindHistory: createFindHistory };
})(typeof window !== "undefined" ? window : globalThis);
