/**
 * DotJSON 核心 JSON 能力（对照 mac DotJSONCore 的设计契约）。
 * 浏览器侧纯 JS，无第三方依赖。
 */
(function (global) {
  "use strict";

  const INDENTS = {
    twoSpaces: "  ",
    fourSpaces: "    ",
    tab: "\t",
  };

  function tryParse(text) {
    const trimmed = String(text ?? "").replace(/^\uFEFF/, "");
    if (!trimmed.trim()) {
      return { ok: false, error: "Empty input.", value: null };
    }
    try {
      return { ok: true, error: null, value: JSON.parse(trimmed), text: trimmed };
    } catch (err) {
      return {
        ok: false,
        error: err && err.message ? err.message : String(err),
        value: null,
        text: trimmed,
      };
    }
  }

  /**
   * 从 JSON.parse 异常 message 提取 V8 `position`，换算为 1-based 行号。
   * 无法提取时返回 null。
   */
  function parseErrorLine(text) {
    const source = String(text ?? "").replace(/^\uFEFF/, "");
    if (!source.trim()) return null;
    try {
      JSON.parse(source);
      return null;
    } catch (err) {
      const message = err && err.message ? String(err.message) : String(err);
      const match = message.match(/position\s+(\d+)/i);
      if (!match) return null;
      const position = Number(match[1]);
      if (!Number.isFinite(position) || position < 0) return null;
      const offset = Math.min(position, source.length);
      let line = 1;
      for (let i = 0; i < offset; i += 1) {
        if (source[i] === "\n") line += 1;
      }
      return line;
    }
  }

  function encodeLeaf(value) {
    return JSON.stringify(value);
  }

  function prettyPrint(value, indent, level) {
    const prefix = indent.repeat(level);
    const childPrefix = indent.repeat(level + 1);

    if (value !== null && typeof value === "object" && !Array.isArray(value)) {
      const keys = Object.keys(value).sort();
      if (!keys.length) return "{}";
      const items = keys.map((key) => {
        return `${childPrefix}${encodeLeaf(key)}: ${prettyPrint(value[key], indent, level + 1)}`;
      });
      return `{\n${items.join(",\n")}\n${prefix}}`;
    }

    if (Array.isArray(value)) {
      if (!value.length) return "[]";
      const items = value.map((item) => `${childPrefix}${prettyPrint(item, indent, level + 1)}`);
      return `[\n${items.join(",\n")}\n${prefix}]`;
    }

    return encodeLeaf(value);
  }

  function formatSingle(text, indentKey) {
    const parsed = tryParse(text);
    if (!parsed.ok) {
      throw new Error(parsed.error);
    }
    const indent = INDENTS[indentKey] || INDENTS.fourSpaces;
    return prettyPrint(parsed.value, indent, 0);
  }

  function minifySingle(text) {
    const parsed = tryParse(text);
    if (!parsed.ok) {
      throw new Error(parsed.error);
    }
    return JSON.stringify(parsed.value);
  }

  /** 每一非空行都是 JSON 时返回这些行。 */
  function independentJSONLines(text) {
    const lines = String(text)
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    if (lines.length < 2 || !lines.every((line) => tryParse(line).ok)) return null;
    return lines;
  }

  function format(text, indentKey) {
    if (tryParse(text).ok) return formatSingle(text, indentKey);
    const lines = independentJSONLines(text);
    if (lines) return lines.map((line) => formatSingle(line, indentKey)).join("\n");
    return formatSingle(text, indentKey);
  }

  function minify(text) {
    if (tryParse(text).ok) return minifySingle(text);
    const lines = independentJSONLines(text);
    if (lines) return lines.map((line) => minifySingle(line)).join("\n");
    return minifySingle(text);
  }

  /** 解析完整三反引号围栏；仅接受空 / json / python 标签。 */
  function extractFencedCandidates(input) {
    const result = [];
    let cursor = 0;
    while (cursor < input.length) {
      const opening = input.indexOf("```", cursor);
      if (opening === -1) break;
      const headerStart = opening + 3;
      const headerEnd = input.indexOf("\n", headerStart);
      if (headerEnd === -1) {
        throw new Error("Incomplete Markdown code fence.");
      }
      const closing = input.indexOf("```", headerEnd + 1);
      if (closing === -1) {
        throw new Error("Incomplete Markdown code fence.");
      }
      const label = input.slice(headerStart, headerEnd).trim().toLowerCase();
      if (label && label !== "json" && label !== "python") {
        throw new Error("Unsupported Markdown code fence language.");
      }
      result.push(input.slice(headerEnd + 1, closing));
      cursor = closing + 3;
    }
    return result;
  }

  /** 字符串感知地扫描顶层完整对象/数组候选。 */
  function extractBalancedCandidates(input) {
    const result = [];
    const stack = [];
    let rootStart = -1;
    let quote = null;
    let escaped = false;

    for (let i = 0; i < input.length; i += 1) {
      const ch = input[i];

      if (rootStart !== -1 && quote !== null) {
        if (escaped) {
          escaped = false;
        } else if (ch === "\\") {
          escaped = true;
        } else if (ch === quote) {
          quote = null;
        }
        continue;
      }

      if (rootStart !== -1 && (ch === '"' || ch === "'")) {
        quote = ch;
        continue;
      }

      if (ch === "{" || ch === "[") {
        if (rootStart === -1) rootStart = i;
        stack.push(ch);
        continue;
      }

      if ((ch === "}" || ch === "]") && rootStart !== -1) {
        const opening = stack[stack.length - 1];
        if (
          !opening ||
          !(
            (opening === "{" && ch === "}") ||
            (opening === "[" && ch === "]")
          )
        ) {
          throw new Error("Mismatched closing bracket.");
        }
        stack.pop();
        if (stack.length === 0) {
          result.push(input.slice(rootStart, i + 1));
          rootStart = -1;
        }
      }
    }

    if (rootStart !== -1) {
      throw new Error("Incomplete JSON object or array.");
    }
    return result;
  }

  /**
   * 抽取唯一候选（对齐 mac JSONCandidateExtractor）。
   * 根外仅有空白时保留整段文本，避免吞掉结尾换行。
   */
  function extractUnique(input) {
    if (input.includes("```")) {
      const fenced = extractFencedCandidates(input);
      if (fenced.length !== 1) {
        throw new Error("Multiple JSON candidates found.");
      }
      return fenced[0];
    }

    const balanced = extractBalancedCandidates(input);
    if (balanced.length !== 1) {
      throw new Error(
        balanced.length === 0
          ? "No complete JSON object or array found."
          : "Multiple JSON candidates found."
      );
    }
    if (input.trim() === balanced[0]) {
      return input;
    }
    return balanced[0];
  }

  function isWs(ch) {
    return typeof ch === "string" && /\s/.test(ch);
  }

  function isLooseBracket(ch) {
    return ch === "{" || ch === "}" || ch === "[" || ch === "]";
  }

  /** 配对括号的结束位置（不含该字符）。字符串内的括号忽略。 */
  function matchEnd(text, start) {
    const from = start == null ? 0 : start;
    if (from >= text.length) return null;
    const opening = text[from];
    if (opening !== "{" && opening !== "[") return null;
    const stack = [];
    let quote = null;
    let escaped = false;
    for (let i = from; i < text.length; i += 1) {
      const character = text[i];
      if (quote) {
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === quote) quote = null;
        continue;
      }
      if (character === '"' || character === "'") {
        quote = character;
        continue;
      }
      if (character === "{" || character === "[") {
        stack.push(character);
      } else if (character === "}" || character === "]") {
        const open = stack.pop();
        const matched = (open === "{" && character === "}") || (open === "[" && character === "]");
        if (!matched) return null;
        if (stack.length === 0) return i + 1;
      }
    }
    return null;
  }

  /** 深度为 1 的 `=` 才是键值分隔符。 */
  function hasStructuralEquals(text) {
    let depth = 0;
    let quote = null;
    let escaped = false;
    for (let i = 0; i < text.length; i += 1) {
      const character = text[i];
      if (quote) {
        if (escaped) escaped = false;
        else if (character === "\\") escaped = true;
        else if (character === quote) quote = null;
        continue;
      }
      if (character === '"' || character === "'") {
        quote = character;
        continue;
      }
      if (character === "{" || character === "[") {
        depth += 1;
        continue;
      }
      if (character === "}" || character === "]") {
        depth = Math.max(0, depth - 1);
        continue;
      }
      if (character === "=" && depth === 1) return true;
    }
    return false;
  }

  function splitTopLevel(text) {
    const parts = [];
    let index = 0;
    while (index < text.length) {
      while (index < text.length && (isWs(text[index]) || text[index] === ",")) index += 1;
      if (index >= text.length) break;
      if (text[index] !== "{" && text[index] !== "[") return null;
      const end = matchEnd(text, index);
      if (end == null) return null;
      parts.push(text.slice(index, end));
      index = end;
    }
    return parts.length ? parts : null;
  }

  function isWrapper(text) {
    if (text[0] !== "{" || text[text.length - 1] !== "}") return false;
    if (matchEnd(text) !== text.length) return false;
    const inner = text.slice(1, -1).trim();
    if (inner[0] !== "{" && inner[0] !== "[") return false;
    return !hasStructuralEquals(text);
  }

  function peelOuter(text) {
    const trimmed = text.trim();
    if (!trimmed) return null;
    if (trimmed[0] === "}" || trimmed[0] === "]") return trimmed.slice(1).trim();
    if (isWrapper(trimmed)) return trimmed.slice(1, -1).trim();
    if (matchEnd(trimmed) == null) {
      const rest = trimmed.slice(1).trim();
      if ((trimmed[0] === "{" || trimmed[0] === "[") && (rest[0] === "{" || rest[0] === "[")) {
        return rest;
      }
      return null;
    }
    const end = matchEnd(trimmed);
    if (end != null && end < trimmed.length) {
      const rest = trimmed.slice(end).trim();
      const last = trimmed[trimmed.length - 1];
      if (rest && [...rest].every(isLooseBracket) && isLooseBracket(last)) {
        return trimmed.slice(0, -1).trim();
      }
    }
    return null;
  }

  function skipWs(state) {
    while (state.index < state.text.length && isWs(state.text[state.index])) state.index += 1;
  }

  function peekAt(state) {
    return state.index < state.text.length ? state.text[state.index] : "";
  }

  function consumeAt(state, expected) {
    if (peekAt(state) !== expected) return false;
    state.index += 1;
    return true;
  }

  function isEmptyObject(text) {
    return text[0] === "{" && text[text.length - 1] === "}" && text.slice(1, -1).trim() === "";
  }

  function parseEquals(text) {
    const state = { text, index: 0 };
    skipWs(state);
    const value = parseEqualsValue(state, false);
    skipWs(state);
    if (state.index !== text.length) {
      throw new Error("Input cannot be repaired without guessing.");
    }
    return value;
  }

  function parseEqualsValue(state, inArray) {
    skipWs(state);
    if (peekAt(state) === "{") {
      const end = matchEnd(state.text, state.index);
      if (end == null) throw new Error("Input cannot be repaired without guessing.");
      const slice = state.text.slice(state.index, end);
      if (hasStructuralEquals(slice) || isEmptyObject(slice)) return parseEqualsObject(state);
      state.index = end;
      return JSON.stringify(slice);
    }
    if (peekAt(state) === "[") return parseEqualsArray(state);
    return parseEqualsScalar(state, inArray);
  }

  function parseEqualsObject(state) {
    if (!consumeAt(state, "{")) throw new Error("Input cannot be repaired without guessing.");
    skipWs(state);
    if (consumeAt(state, "}")) return "{}";
    const pairs = [];
    while (state.index < state.text.length) {
      skipWs(state);
      const key = readEqualsKey(state);
      if (!consumeAt(state, "=")) throw new Error("Input cannot be repaired without guessing.");
      const value = parseEqualsValue(state, false);
      const existing = pairs.findIndex((pair) => pair[0] === key);
      if (existing >= 0) pairs[existing][1] = value;
      else pairs.push([key, value]);
      skipWs(state);
      if (consumeAt(state, ",")) {
        skipWs(state);
        if (consumeAt(state, "}")) break;
        continue;
      }
      if (!consumeAt(state, "}")) throw new Error("Input cannot be repaired without guessing.");
      break;
    }
    return `{${pairs.map((pair) => `${JSON.stringify(pair[0])}:${pair[1]}`).join(",")}}`;
  }

  function parseEqualsArray(state) {
    if (!consumeAt(state, "[")) throw new Error("Input cannot be repaired without guessing.");
    skipWs(state);
    if (consumeAt(state, "]")) return "[]";
    const items = [];
    while (state.index < state.text.length) {
      items.push(parseEqualsValue(state, true));
      skipWs(state);
      if (consumeAt(state, ",")) {
        skipWs(state);
        if (consumeAt(state, "]")) break;
        continue;
      }
      if (!consumeAt(state, "]")) throw new Error("Input cannot be repaired without guessing.");
      break;
    }
    return `[${items.join(",")}]`;
  }

  function readEqualsKey(state) {
    const start = state.index;
    while (state.index < state.text.length) {
      const character = state.text[state.index];
      if (character === "=" || character === "}" || character === ",") break;
      state.index += 1;
    }
    const key = state.text.slice(start, state.index).trim();
    if (!key) throw new Error("Object key is empty.");
    return key;
  }

  function commaEndsObjectValue(state) {
    let cursor = state.index + 1;
    while (cursor < state.text.length && isWs(state.text[cursor])) cursor += 1;
    if (cursor >= state.text.length || state.text[cursor] === "}" || state.text[cursor] === "]") {
      return true;
    }
    let keyEnd = cursor;
    while (keyEnd < state.text.length) {
      const character = state.text[keyEnd];
      if (character === "=") return state.text.slice(cursor, keyEnd).trim().length > 0;
      if (
        character === "," ||
        character === "}" ||
        character === "]" ||
        character === "{" ||
        character === "["
      ) {
        return false;
      }
      keyEnd += 1;
    }
    return false;
  }

  function parseEqualsScalar(state, inArray) {
    const start = state.index;
    let end = state.index;
    while (state.index < state.text.length) {
      const character = state.text[state.index];
      if (character === "=") throw new Error("Equals sign inside a value cannot be repaired.");
      if (character === ",") {
        if (inArray || commaEndsObjectValue(state)) break;
        state.index += 1;
        end = state.index;
        continue;
      }
      if (character === "}" || character === "]") break;
      state.index += 1;
      end = state.index;
    }
    const raw = state.text.slice(start, end).trim();
    if (inArray && !raw) throw new Error("Input cannot be repaired without guessing.");
    if (!raw) return '""';
    if (raw === "null") return "null";
    return JSON.stringify(raw);
  }

  function repairEqualsPart(part) {
    let text = part.trim();
    for (let n = 0; n < 16; n += 1) {
      const peeled = peelOuter(text);
      if (peeled == null || peeled === text) break;
      const nested = splitTopLevel(peeled);
      if (nested && nested.length > 1) return joinEqualsParts(nested);
      text = peeled;
    }
    if (tryParse(text).ok) return text;
    if (!hasStructuralEquals(text)) {
      try {
        const repaired = repairPythonLiteral(text);
        if (tryParse(repaired).ok) return repaired;
      } catch (error) {
        if (text[0] === "[") return parseEquals(text);
        throw error;
      }
    }
    return parseEquals(text);
  }

  function joinEqualsParts(parts) {
    return parts.map((part) => repairEqualsPart(part)).join("\n");
  }

  function convertKeyValue(layout) {
    const trimmed = layout.trim();
    const parts = splitTopLevel(trimmed);
    if (!parts) return null;
    if (parts.length === 1 && !hasStructuralEquals(parts[0])) {
      try {
        const repaired = repairPythonLiteral(layout);
        if (!tryParse(repaired).ok) return null;
        return repaired;
      } catch (error) {
        if (parts[0][0] !== "[") throw error;
        return parseEquals(parts[0]);
      }
    }
    return joinEqualsParts(parts);
  }

  /** 文本不属于键值语法时返回 null。 */
  function repairKeyValue(input) {
    let layout = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
    for (let n = 0; n < 64; n += 1) {
      const trimmed = layout.trim();
      const peeled = peelOuter(trimmed);
      if (peeled != null && peeled !== trimmed) {
        layout = peeled;
        continue;
      }
      return convertKeyValue(layout);
    }
    return null;
  }

  /** 单引号、True/False/None、尾逗号。结果不一定是合法 JSON。 */
  function repairPythonLiteral(src) {
    let out = "";
    let i = 0;

    while (i < src.length) {
      const ch = src[i];

      if (ch === "'") {
        i += 1;
        let decoded = "";
        while (i < src.length) {
          const c = src[i];
          if (c === "'") {
            i += 1;
            break;
          }
          if (c === "\\") {
            i += 1;
            if (i >= src.length) throw new Error("Unterminated escape in single-quoted string.");
            const esc = src[i];
            if (esc === "n") decoded += "\n";
            else if (esc === "t") decoded += "\t";
            else if (esc === "r") decoded += "\r";
            else if (esc === "\\" || esc === "'" || esc === '"') decoded += esc;
            else decoded += esc;
            i += 1;
            continue;
          }
          if (c === "\n" || c === "\r") {
            throw new Error("Single-quoted strings cannot contain raw newlines.");
          }
          decoded += c;
          i += 1;
        }
        out += JSON.stringify(decoded);
        continue;
      }

      if (ch === '"') {
        out += ch;
        i += 1;
        let escaped = false;
        while (i < src.length) {
          const c = src[i];
          out += c;
          i += 1;
          if (escaped) {
            escaped = false;
          } else if (c === "\\") {
            escaped = true;
          } else if (c === '"') {
            break;
          }
        }
        continue;
      }

      if (/[A-Za-z_]/.test(ch)) {
        let start = i;
        i += 1;
        while (i < src.length && /[A-Za-z0-9_]/.test(src[i])) i += 1;
        const ident = src.slice(start, i);
        if (ident === "True" || ident === "true") out += "true";
        else if (ident === "False" || ident === "false") out += "false";
        else if (ident === "None" || ident === "null") out += "null";
        else throw new Error(`Unsupported identifier: ${ident}`);
        continue;
      }

      if (ch === ",") {
        let j = i + 1;
        while (j < src.length && /\s/.test(src[j])) j += 1;
        if (src[j] === "}" || src[j] === "]") {
          i += 1;
          continue;
        }
      }

      out += ch;
      i += 1;
    }

    return out;
  }

  /** 合法 JSON 原样返回。键值文本优先，其余再走 Python 字面量修复。 */
  function repair(input) {
    const original = String(input ?? "").replace(/^\uFEFF/, "");
    if (tryParse(original).ok) return original;

    const equals = repairKeyValue(original);
    if (equals != null) return equals;

    const candidate = extractUnique(original);
    const equalsCandidate = repairKeyValue(candidate);
    if (equalsCandidate != null) return equalsCandidate;

    const out = repairPythonLiteral(candidate);
    if (!tryParse(out).ok) {
      throw new Error("Input cannot be repaired without guessing.");
    }
    return out;
  }

  function valueType(value) {
    if (value === null) return "null";
    if (Array.isArray(value)) return "array";
    return typeof value;
  }

  function summarize(value) {
    const t = valueType(value);
    if (t === "string") return JSON.stringify(value);
    if (t === "number" || t === "boolean" || t === "null") return String(value);
    if (t === "array") return `Array(${value.length})`;
    if (t === "object") return `Object(${Object.keys(value).length})`;
    return String(value);
  }

  function buildTree(value, key, jsonPath, idPrefix) {
    const type = valueType(value);
    const id = idPrefix;
    const node = {
      id,
      key: key == null ? "" : String(key),
      type,
      jsonPath,
      summary: summarize(value),
      value,
      children: [],
    };

    if (type === "object") {
      const keys = Object.keys(value);
      keys.forEach((k, index) => {
        const childPath = `${jsonPath}.${k}`;
        node.children.push(buildTree(value[k], k, childPath, `${id}.${index}`));
      });
    } else if (type === "array") {
      value.forEach((item, index) => {
        const childPath = `${jsonPath}[${index}]`;
        node.children.push(buildTree(item, String(index), childPath, `${id}.${index}`));
      });
    }

    return node;
  }

  function buildRootTree(text) {
    const parsed = tryParse(text);
    if (!parsed.ok) return { ok: false, error: parsed.error, root: null };
    const root = buildTree(parsed.value, "root", "$", "0");
    return { ok: true, error: null, root };
  }

  function collectSearchMatches(node, query, out) {
    if (!query) return;
    const q = query.toLowerCase();
    const hay = `${node.key} ${node.summary} ${node.jsonPath}`.toLowerCase();
    if (hay.includes(q)) {
      out.push({ id: node.id, path: node.jsonPath, ancestors: [] });
    }
    node.children.forEach((child) => collectSearchMatches(child, query, out));
  }

  function findNodeById(node, id) {
    if (node.id === id) return node;
    for (const child of node.children) {
      const found = findNodeById(child, id);
      if (found) return found;
    }
    return null;
  }

  function ancestorIds(root, targetId) {
    const path = [];
    function walk(node, trail) {
      if (node.id === targetId) {
        path.push(...trail);
        return true;
      }
      for (const child of node.children) {
        if (walk(child, trail.concat(node.id))) return true;
      }
      return false;
    }
    walk(root, []);
    return path;
  }

  function copyValueText(node) {
    if (!node) return "";
    if (node.type === "string") return String(node.value);
    if (node.type === "object" || node.type === "array") {
      return JSON.stringify(node.value);
    }
    return String(node.value);
  }

  global.DotJSONCore = {
    INDENTS,
    tryParse,
    parseErrorLine,
    format,
    minify,
    repair,
    buildRootTree,
    collectSearchMatches,
    findNodeById,
    ancestorIds,
    copyValueText,
  };
})(typeof window !== "undefined" ? window : globalThis);
