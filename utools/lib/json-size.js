(function (global) {
  "use strict";
  const LARGE_JSON_THRESHOLD_BYTES = 819200;
  function utf8ByteLength(text) {
    if (typeof TextEncoder !== "undefined") {
      return new TextEncoder().encode(String(text)).length;
    }
    // Fallback approximate for older hosts.
    return unescape(encodeURIComponent(String(text))).length;
  }
  function isLargeJSON(textOrBytes) {
    const n = typeof textOrBytes === "number" ? textOrBytes : utf8ByteLength(textOrBytes);
    return n > LARGE_JSON_THRESHOLD_BYTES;
  }
  global.DotJSONSize = { LARGE_JSON_THRESHOLD_BYTES, utf8ByteLength, isLargeJSON };
})(typeof window !== "undefined" ? window : globalThis);
