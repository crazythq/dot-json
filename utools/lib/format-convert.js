/**
 * JSON → XML / YAML / TOML（无联网依赖；对照 Mac 序列化器语义）。
 */
(function (global) {
  "use strict";
  const core = global.DotJSONCore;

  function isPlainObject(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }

  function parseOrRepair(text) {
    let parsed = core.tryParse(text);
    if (!parsed.ok) {
      const repaired = core.repair(text);
      parsed = core.tryParse(repaired);
    }
    if (!parsed.ok) throw new Error(parsed.error || "Cannot parse");
    return parsed.value;
  }

  function yamlString(value) {
    const s = String(value);
    let escaped = "";
    for (let i = 0; i < s.length; i += 1) {
      const ch = s[i];
      if (ch === "\\") escaped += "\\\\";
      else if (ch === '"') escaped += '\\"';
      else if (ch === "\n") escaped += "\\n";
      else if (ch === "\r") escaped += "\\r";
      else if (ch === "\t") escaped += "\\t";
      else escaped += ch;
    }
    return '"' + escaped + '"';
  }

  function needsYamlQuote(value) {
    if (value === "") return true;
    if (/[:#{}\[\],&*!|>'"%@`]/.test(value)) return true;
    if (/^\s|\s$/.test(value)) return true;
    const lowered = value.toLowerCase();
    if (["true", "false", "null", "yes", "no", "~"].includes(lowered)) return true;
    if (!Number.isNaN(Number(value)) && value.trim() !== "") return true;
    return false;
  }

  function yamlKey(key) {
    return needsYamlQuote(key) ? yamlString(key) : key;
  }

  function yamlScalar(value) {
    if (value === null) return "null";
    if (typeof value === "boolean") return value ? "true" : "false";
    if (typeof value === "number") return String(value);
    if (typeof value === "string") return needsYamlQuote(value) ? yamlString(value) : value;
    return "null";
  }

  function emitYaml(value, indent, level) {
    const pad = indent.repeat(level);
    if (isPlainObject(value)) {
      const keys = Object.keys(value);
      if (!keys.length) return "{}";
      return keys
        .map((k) => {
          const v = value[k];
          if (isPlainObject(v) && Object.keys(v).length === 0) return pad + yamlKey(k) + ": {}";
          if (Array.isArray(v) && v.length === 0) return pad + yamlKey(k) + ": []";
          if (isPlainObject(v) || Array.isArray(v)) {
            return pad + yamlKey(k) + ":\n" + emitYaml(v, indent, level + 1);
          }
          return pad + yamlKey(k) + ": " + yamlScalar(v);
        })
        .join("\n");
    }
    if (Array.isArray(value)) {
      if (!value.length) return "[]";
      return value
        .map((item) => {
          if (isPlainObject(item) && Object.keys(item).length === 0) return pad + "- {}";
          if (Array.isArray(item) && item.length === 0) return pad + "- []";
          if (isPlainObject(item)) {
            const keys = Object.keys(item);
            const first = keys[0];
            const rest = keys.slice(1);
            let firstLine;
            const fv = item[first];
            if (isPlainObject(fv) || Array.isArray(fv)) {
              firstLine = pad + "- " + yamlKey(first) + ":\n" + emitYaml(fv, indent, level + 2);
            } else {
              firstLine = pad + "- " + yamlKey(first) + ": " + yamlScalar(fv);
            }
            if (!rest.length) return firstLine;
            const restObj = {};
            rest.forEach((k) => {
              restObj[k] = item[k];
            });
            return firstLine + "\n" + emitYaml(restObj, indent, level + 1);
          }
          if (Array.isArray(item)) return pad + "-\n" + emitYaml(item, indent, level + 1);
          return pad + "- " + yamlScalar(item);
        })
        .join("\n");
    }
    return yamlScalar(value);
  }

  function toYAML(text, indentKey) {
    const value = parseOrRepair(text);
    const indent = (core.INDENTS && core.INDENTS[indentKey]) || "    ";
    return emitYaml(value, indent === "\t" ? "  " : indent.slice(0, 2) || "  ", 0);
  }

  function tomlString(value) {
    let escaped = "";
    const s = String(value);
    for (let i = 0; i < s.length; i += 1) {
      const ch = s[i];
      if (ch === "\\") escaped += "\\\\";
      else if (ch === '"') escaped += '\\"';
      else if (ch === "\n") escaped += "\\n";
      else if (ch === "\r") escaped += "\\r";
      else if (ch === "\t") escaped += "\\t";
      else escaped += ch;
    }
    return '"' + escaped + '"';
  }

  function tomlKey(key) {
    if (/^[A-Za-z0-9_-]+$/.test(key)) return key;
    return tomlString(key);
  }

  function tomlScalar(value) {
    if (value === null) return '""'; // JSON null → empty string
    if (typeof value === "boolean") return value ? "true" : "false";
    if (typeof value === "number") return String(value);
    if (typeof value === "string") return tomlString(value);
    return '""';
  }

  function tomlArray(items) {
    return (
      "[" +
      items
        .map((item) => {
          if (Array.isArray(item)) return tomlArray(item);
          if (isPlainObject(item)) {
            const body = Object.keys(item)
              .map((k) => tomlKey(k) + " = " + tomlScalar(item[k]))
              .join(", ");
            return "{ " + body + " }";
          }
          return tomlScalar(item);
        })
        .join(", ") +
      "]"
    );
  }

  function emitTomlTable(obj, path) {
    const scalarLines = [];
    const objectSections = [];
    const arrayOfTables = [];
    Object.keys(obj).forEach((key) => {
      const value = obj[key];
      if (isPlainObject(value)) {
        const childPath = path.concat(key);
        const header = "[" + childPath.map(tomlKey).join(".") + "]";
        const body = emitTomlTable(value, childPath);
        objectSections.push(body ? header + "\n" + body : header);
      } else if (Array.isArray(value) && value.length && value.every(isPlainObject)) {
        const childPath = path.concat(key);
        const header = "[[" + childPath.map(tomlKey).join(".") + "]]";
        value.forEach((item) => {
          const body = emitTomlTable(item, childPath);
          arrayOfTables.push(body ? header + "\n" + body : header);
        });
      } else if (Array.isArray(value)) {
        scalarLines.push(tomlKey(key) + " = " + tomlArray(value));
      } else {
        scalarLines.push(tomlKey(key) + " = " + tomlScalar(value));
      }
    });
    const parts = [];
    if (scalarLines.length) parts.push(scalarLines.join("\n"));
    parts.push.apply(parts, objectSections);
    parts.push.apply(parts, arrayOfTables);
    return parts.join("\n\n");
  }

  function toTOML(text) {
    const value = parseOrRepair(text);
    if (Array.isArray(value)) throw new Error("TOML conversion failed: top-level array is not supported.");
    if (!isPlainObject(value)) throw new Error("Conversion to TOML failed.");
    return emitTomlTable(value, []);
  }

  function sanitizeName(raw) {
    const base = String(raw || "").trim() || "item";
    let result = "";
    for (let i = 0; i < base.length; i += 1) {
      const ch = base[i];
      const allowed = /[A-Za-z0-9_\-.]/.test(ch);
      if (i === 0) {
        if (/[A-Za-z_]/.test(ch)) result += ch;
        else {
          result += "_";
          if (allowed) result += ch;
        }
      } else if (allowed) result += ch;
      else result += "_";
    }
    return result || "item";
  }

  function escapeXml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&apos;");
  }

  function emitXml(name, value, indent, level) {
    const pad = indent.repeat(level);
    const tag = sanitizeName(name);
    if (isPlainObject(value)) {
      const keys = Object.keys(value);
      if (!keys.length) return pad + "<" + tag + "/>";
      const children = keys.map((k) => emitXml(k, value[k], indent, level + 1)).join("\n");
      return pad + "<" + tag + ">\n" + children + "\n" + pad + "</" + tag + ">";
    }
    if (Array.isArray(value)) {
      if (!value.length) return pad + "<" + tag + "/>";
      return value.map((item) => emitXml(name, item, indent, level)).join("\n");
    }
    if (value === null) return pad + "<" + tag + "/>";
    return pad + "<" + tag + ">" + escapeXml(value) + "</" + tag + ">";
  }

  function toXML(text, indentKey) {
    const value = parseOrRepair(text);
    if (Array.isArray(value)) throw new Error("XML conversion failed: top-level array is not supported.");
    const indent = (core.INDENTS && core.INDENTS[indentKey]) || "  ";
    const padIndent = indent === "\t" ? "  " : indent.slice(0, 2) || "  ";
    if (isPlainObject(value)) {
      const keys = Object.keys(value);
      if (!keys.length) return '<?xml version="1.0" encoding="UTF-8"?>\n<root/>';
      const body = keys.map((k) => emitXml(k, value[k], padIndent, 1)).join("\n");
      return '<?xml version="1.0" encoding="UTF-8"?>\n<root>\n' + body + "\n</root>";
    }
    const inner = emitXml("value", value, padIndent, 1);
    return '<?xml version="1.0" encoding="UTF-8"?>\n<root>\n' + inner + "\n</root>";
  }

  global.DotJSONFormatConvert = { toYAML, toTOML, toXML };
})(typeof window !== "undefined" ? window : globalThis);
