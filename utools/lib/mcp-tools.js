"use strict";

require("./json-core.js");
require("./python-literal.js");
require("./json-diff.js");
require("./jsonl.js");

const MAX_TEXT_BYTES = 2000000;

const INDENT_KEYS = {
  twoSpaces: true,
  fourSpaces: true,
  tab: true,
};

function requireString(params, field) {
  const value = params ? params[field] : undefined;
  if (typeof value !== "string") {
    throw new Error(field + " 必须是字符串");
  }
  return value;
}

function assertSize(text, field) {
  if (Buffer.byteLength(text, "utf8") > MAX_TEXT_BYTES) {
    throw new Error(field + " 超过 2000000 字节");
  }
}

function indentArg(params) {
  if (!params || !Object.prototype.hasOwnProperty.call(params, "indent") || params.indent === undefined) {
    return "fourSpaces";
  }
  if (!INDENT_KEYS[params.indent]) {
    throw new Error("indent 只能是 twoSpaces、fourSpaces 或 tab");
  }
  return params.indent;
}

function showArg(params) {
  if (!params || !Object.prototype.hasOwnProperty.call(params, "show") || params.show === undefined) {
    return true;
  }
  if (typeof params.show !== "boolean") {
    throw new Error("show 必须是布尔值");
  }
  return params.show;
}

function unescapePastedJson(text) {
  if (text.indexOf("\\") === -1) return text;
  return text.replace(/\\([nrt"\\])/g, function (_match, ch) {
    if (ch === "n") return "\n";
    if (ch === "r") return "\r";
    if (ch === "t") return "\t";
    if (ch === '"') return '"';
    return "\\";
  });
}

function unwrapDocument(value) {
  const core = globalThis.DotJSONCore;
  if (typeof value === "string") {
    const inner = core.tryParse(value);
    if (inner.ok) return unwrapDocument(inner.value);
    return value;
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const structuredText = value.structuredContent && value.structuredContent.text;
  if (typeof structuredText === "string") {
    const inner = core.tryParse(structuredText);
    if (inner.ok) return unwrapDocument(inner.value);
  }
  const contentText = value.content && value.content[0] && value.content[0].text;
  if (typeof contentText === "string") {
    const inner = core.tryParse(contentText);
    if (inner.ok) return unwrapDocument(inner.value);
  }
  return value;
}

function parseDocument(text) {
  const core = globalThis.DotJSONCore;
  const direct = core.tryParse(text);
  if (direct.ok) return unwrapDocument(direct.value);
  const unescaped = unescapePastedJson(text);
  if (unescaped !== text) {
    const again = core.tryParse(unescaped);
    if (again.ok) return unwrapDocument(again.value);
  }
  throw new Error(direct.error || "不是合法 JSON");
}

function jsonSource(text) {
  try {
    return JSON.stringify(parseDocument(text));
  } catch (_err) {
    const unescaped = unescapePastedJson(text);
    return unescaped === text ? text : unescaped;
  }
}

function jsonFormat(params) {
  const text = requireString(params, "text");
  assertSize(text, "text");
  return globalThis.DotJSONCore.format(JSON.stringify(parseDocument(text)), indentArg(params));
}

function jsonMinify(params) {
  const text = requireString(params, "text");
  assertSize(text, "text");
  return JSON.stringify(parseDocument(text));
}

function jsonRepair(params) {
  const text = requireString(params, "text");
  assertSize(text, "text");
  const candidates = [text];
  const unescaped = unescapePastedJson(text);
  if (unescaped !== text) candidates.push(unescaped);
  let lastError = null;
  for (let i = 0; i < candidates.length; i += 1) {
    try {
      return globalThis.DotJSONCore.repair(candidates[i]);
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error("不是合法 JSON");
}

function jsonToPython(params) {
  const text = requireString(params, "text");
  assertSize(text, "text");
  return globalThis.DotJSONPython.toPython(jsonSource(text), indentArg(params));
}

function pythonToJson(params) {
  const text = requireString(params, "text");
  assertSize(text, "text");
  return globalThis.DotJSONPython.toJSON(jsonSource(text), indentArg(params));
}

function repairSide(text, side) {
  const core = globalThis.DotJSONCore;
  const parsed = core.tryParse(text);
  if (parsed.ok) return { repaired: false, value: parsed.value };
  try {
    const repairedText = core.repair(text);
    const again = core.tryParse(repairedText);
    if (!again.ok) throw new Error(again.error || "无法修复");
    return {
      repaired: true,
      value: again.value,
      text: core.format(JSON.stringify(again.value), "fourSpaces"),
    };
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    throw new Error(side + ": " + message);
  }
}

function publicRow(row) {
  return {
    kind: row.kind,
    path: row.path,
    leftValue: row.leftValue === undefined ? null : row.leftValue,
    rightValue: row.rightValue === undefined ? null : row.rightValue,
  };
}

function jsonDiff(params) {
  const leftText = requireString(params, "left");
  const rightText = requireString(params, "right");
  assertSize(leftText, "left");
  assertSize(rightText, "right");
  const show = showArg(params);
  const left = repairSide(leftText, "left");
  const right = repairSide(rightText, "right");
  const compared = globalThis.DotJSONDiff.compare(
    JSON.stringify(left.value),
    JSON.stringify(right.value)
  );
  return {
    show: show,
    body: {
      left: left.repaired ? { repaired: true, text: left.text } : { repaired: false },
      right: right.repaired ? { repaired: true, text: right.text } : { repaired: false },
      rows: compared.rows.map(publicRow),
    },
  };
}

function jsonlParse(params) {
  const text = requireString(params, "text");
  assertSize(text, "text");
  const parsed = globalThis.DotJSONL.parse(text);
  return {
    lines: parsed.lines.map(function (line, at) {
      if (!line.isValid) {
        let error = "不是合法 JSON";
        try {
          JSON.parse(line.rawText);
        } catch (err) {
          error = err && err.message ? err.message : String(err);
        }
        return { index: line.index, isValid: false, value: null, error: error };
      }
      return {
        index: line.index,
        isValid: true,
        value: parsed.parseLine(at),
        error: null,
      };
    }),
  };
}

module.exports = {
  MAX_TEXT_BYTES: MAX_TEXT_BYTES,
  jsonFormat: jsonFormat,
  jsonMinify: jsonMinify,
  jsonRepair: jsonRepair,
  jsonToPython: jsonToPython,
  pythonToJson: pythonToJson,
  jsonDiff: jsonDiff,
  jsonlParse: jsonlParse,
};
