/**
 * 会话文件只接受有限大小的 JSON 对象。损坏或超限时读取结果为空。
 */
const DEFAULT_MAX_CHARS = 32 * 1024 * 1024;

function createSessionGuard(maxChars) {
  const limit = typeof maxChars === "number" && maxChars > 0 ? maxChars : DEFAULT_MAX_CHARS;

  function classify(raw) {
    if (typeof raw !== "string" || !raw) return "missing";
    if (raw.length > limit) return "too-large";
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return "invalid";
      return "ok";
    } catch (_err) {
      return "invalid";
    }
  }

  function prepareWrite(content) {
    const text = String(content ?? "");
    const kind = classify(text);
    if (kind === "too-large") throw new Error("会话内容过大");
    if (kind !== "ok") throw new Error("会话内容不是合法 JSON");
    return text;
  }

  function prepareRead(raw) {
    return classify(raw) === "ok" ? raw : null;
  }

  return {
    classify: classify,
    prepareWrite: prepareWrite,
    prepareRead: prepareRead,
  };
}

module.exports = { createSessionGuard, DEFAULT_MAX_CHARS };
