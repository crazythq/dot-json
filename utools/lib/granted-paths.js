/**
 * 文件授权集合。只登记具体文件，拒绝主目录、盘符根和文件系统根。
 */
const { assertSafeUserPath } = require("./safe-path.js");

function stripTrailingSeparators(value, pathApi) {
  const root = pathApi.parse(value).root;
  let out = value;
  while (out.length > root.length && (out.endsWith("/") || out.endsWith("\\"))) {
    out = out.slice(0, -1);
  }
  return out;
}

function createGrantSet(options) {
  const opts = options || {};
  const pathApi = opts.pathApi;
  if (!pathApi || typeof pathApi.isAbsolute !== "function") {
    throw new Error("path module unavailable");
  }
  const maxEntries = opts.maxEntries > 0 ? opts.maxEntries : 200;
  const caseInsensitive = pathApi.sep === "\\";
  const home = normalizeHome(opts.homedir, pathApi);
  const entries = [];

  function normalizeHome(homedir) {
    if (typeof homedir !== "string" || !homedir) return "";
    const normalized = stripTrailingSeparators(pathApi.normalize(homedir), pathApi);
    return normalized;
  }

  function pathsEqual(left, right) {
    if (!left || !right) return false;
    if (caseInsensitive) return left.toLowerCase() === right.toLowerCase();
    return left === right;
  }

  function normalizeUserPath(filePath) {
    let normalized;
    try {
      normalized = assertSafeUserPath(filePath, pathApi);
    } catch (_err) {
      return null;
    }
    normalized = stripTrailingSeparators(normalized, pathApi);
    if (!normalized || !pathApi.isAbsolute(normalized)) return null;
    if (/(^|[\\/])\.\.([\\/]|$)/.test(normalized)) return null;
    return normalized;
  }

  function isBroad(normalized) {
    const root = pathApi.parse(normalized).root;
    if (!root) return true;
    if (normalized === root || stripTrailingSeparators(root, pathApi) === normalized) return true;
    const base = pathApi.basename(normalized);
    if (!base || base === "." || base === "..") return true;
    if (home && pathsEqual(normalized, home)) return true;
    return false;
  }

  function canonical(filePath) {
    const normalized = normalizeUserPath(filePath);
    if (!normalized || isBroad(normalized)) return null;
    return normalized;
  }

  function add(filePath) {
    const normalized = canonical(filePath);
    if (!normalized) return false;
    const index = entries.indexOf(normalized);
    if (index >= 0) entries.splice(index, 1);
    entries.push(normalized);
    while (entries.length > maxEntries) entries.shift();
    return true;
  }

  function resolve(filePath) {
    const normalized = canonical(filePath);
    if (!normalized) return null;
    if (entries.indexOf(normalized) < 0) return null;
    return normalized;
  }

  function load(list) {
    if (!Array.isArray(list)) return;
    list.forEach(function (item) {
      add(item);
    });
  }

  function list() {
    return entries.slice();
  }

  return {
    add: add,
    resolve: resolve,
    load: load,
    list: list,
  };
}

module.exports = { createGrantSet };
