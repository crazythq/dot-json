(function (global) {
  "use strict";

  function cloneValue(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function deleteNodeById(root, nodeId) {
    if (!root || nodeId === "0" || nodeId === root.id) {
      return { ok: false, error: "cannotDeleteRoot" };
    }
    const node = global.DotJSONCore.findNodeById(root, nodeId);
    if (!node) return { ok: false, error: "missing" };

    const segments = nodeId.split(".").slice(1);
    if (segments.length === 0) return { ok: false, error: "cannotDeleteRoot" };

    const chain = [];
    let parent = root;
    for (let i = 0; i < segments.length; i += 1) {
      const idx = Number(segments[i]);
      if (!Number.isInteger(idx) || idx < 0 || !parent.children || idx >= parent.children.length) {
        return { ok: false, error: "missing" };
      }
      const child = parent.children[idx];
      if (parent.type === "array") {
        chain.push({ type: "index", index: idx });
      } else {
        chain.push({ type: "key", key: child.key });
      }
      parent = child;
    }

    const copy = cloneValue(root.value);
    let cursor = copy;
    for (let p = 0; p < chain.length - 1; p += 1) {
      const part = chain[p];
      cursor = part.type === "key" ? cursor[part.key] : cursor[part.index];
      if (cursor === undefined) return { ok: false, error: "missing" };
    }
    const last = chain[chain.length - 1];
    if (last.type === "key") {
      if (!Object.prototype.hasOwnProperty.call(cursor, last.key)) {
        return { ok: false, error: "missing" };
      }
      delete cursor[last.key];
    } else {
      if (!Array.isArray(cursor) || last.index < 0 || last.index >= cursor.length) {
        return { ok: false, error: "missing" };
      }
      cursor.splice(last.index, 1);
    }
    return { ok: true, value: copy };
  }

  function descendantIds(root, nodeId) {
    const node = global.DotJSONCore.findNodeById(root, nodeId);
    if (!node) return [];
    const out = [];
    function walk(n) {
      out.push(n.id);
      (n.children || []).forEach(walk);
    }
    walk(node);
    return out;
  }

  function unwrapNodeById(root, nodeId) {
    if (!root) return { ok: false, error: "missing" };
    const node = global.DotJSONCore.findNodeById(root, nodeId);
    if (!node) return { ok: false, error: "missing" };

    function fail(error) {
      return { ok: false, error: error };
    }

    if (nodeId === "0" || nodeId === root.id) {
      const children = node.children || [];
      if (!children.length) return fail("noChildren");
      if (node.type === "array") {
        if (children.length === 1) return { ok: true, value: children[0].value };
        return fail("rootAlreadyList");
      }
      if (node.type === "object") {
        if (children.length === 1) return { ok: true, value: children[0].value };
        const list = children.map(function (c) {
          const obj = {};
          obj[c.key] = c.value;
          return obj;
        });
        return { ok: true, value: list };
      }
      return fail("noChildren");
    }

    const segments = nodeId.split(".").slice(1);
    if (!segments.length) return fail("missing");

    const chain = [];
    let parent = root;
    for (let i = 0; i < segments.length; i += 1) {
      const idx = Number(segments[i]);
      if (!Number.isInteger(idx) || idx < 0 || !parent.children || idx >= parent.children.length) {
        return fail("missing");
      }
      const child = parent.children[idx];
      if (parent.type === "array") chain.push({ type: "index", index: idx });
      else chain.push({ type: "key", key: child.key });
      parent = child;
    }

    const last = chain[chain.length - 1];
    if (last.type === "index") return fail("arrayItem");
    if (node.type === "array") return fail("arrayNode");
    if (node.type !== "object") return fail("noChildren");
    const childNodes = node.children || [];
    if (!childNodes.length) return fail("noChildren");

    const copy = cloneValue(root.value);
    let cursor = copy;
    for (let p = 0; p < chain.length - 1; p += 1) {
      const part = chain[p];
      cursor = part.type === "key" ? cursor[part.key] : cursor[part.index];
      if (cursor === undefined) return fail("missing");
    }
    if (Array.isArray(cursor) || typeof cursor !== "object" || cursor === null) return fail("missing");

    const targetKey = last.key;
    if (!Object.prototype.hasOwnProperty.call(cursor, targetKey)) return fail("missing");
    const targetVal = cursor[targetKey];
    if (Array.isArray(targetVal)) return fail("arrayNode");
    if (typeof targetVal !== "object" || targetVal === null) return fail("noChildren");

    const childKeys = Object.keys(targetVal);
    if (!childKeys.length) return fail("noChildren");
    for (let i = 0; i < childKeys.length; i += 1) {
      const ck = childKeys[i];
      if (ck !== targetKey && Object.prototype.hasOwnProperty.call(cursor, ck)) {
        return fail("keyConflict:" + ck);
      }
    }

    const newParent = {};
    Object.keys(cursor).forEach(function (k) {
      if (k === targetKey) {
        childKeys.forEach(function (ck) {
          newParent[ck] = targetVal[ck];
        });
      } else {
        newParent[k] = cursor[k];
      }
    });

    if (chain.length === 1) return { ok: true, value: newParent };

    let parentCursor = copy;
    for (let p = 0; p < chain.length - 2; p += 1) {
      const part = chain[p];
      parentCursor = part.type === "key" ? parentCursor[part.key] : parentCursor[part.index];
    }
    const parentLast = chain[chain.length - 2];
    if (parentLast.type === "key") parentCursor[parentLast.key] = newParent;
    else parentCursor[parentLast.index] = newParent;
    return { ok: true, value: copy };
  }

  global.DotJSONTreeEdit = { deleteNodeById, unwrapNodeById, descendantIds };
})(typeof window !== "undefined" ? window : globalThis);
