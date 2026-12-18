"use strict";
require("../lib/editor-find-scope.js");
const { adjustScopeForReplacement } = globalThis.DotJSONEditorFindScope;

let failed = 0;
function assertEqual(a, e, name) {
  if (JSON.stringify(a) !== JSON.stringify(e)) {
    failed += 1;
    console.error("FAIL", name, "expected", e, "actual", a);
    return;
  }
  console.log("ok  ", name);
}

function findNeedleInScope(text, needle, scope) {
  if (!scope || scope.end <= scope.start) return [];
  const slice = text.slice(scope.start, scope.end);
  const hits = [];
  let from = 0;
  while (from <= slice.length) {
    const idx = slice.indexOf(needle, from);
    if (idx === -1) break;
    hits.push(scope.start + idx);
    from = idx + Math.max(needle.length, 1);
  }
  return hits;
}

function applyReplaces(text, scope, replacements) {
  let s = scope;
  let t = text;
  replacements.forEach(function (r) {
    s = adjustScopeForReplacement(s, r.start, r.end, r.rep.length);
    t = t.slice(0, r.start) + r.rep + t.slice(r.end);
  });
  return { text: t, scope: s };
}

// 缩短：选区内 bb 全部删掉后，不应在钉住范围内搜到文首的 aa
{
  const base = "aa xx bb bb aa";
  const scope0 = { start: 6, end: 11 };
  const { text, scope } = applyReplaces(base, scope0, [
    { start: 9, end: 11, rep: "" },
    { start: 6, end: 8, rep: "" },
  ]);
  assertEqual(text, "aa xx   aa", "shrink text after bb removal");
  assertEqual(findNeedleInScope(text, "aa", scope), [], "shrink no aa in pinned scope");
}

// 变长：第一处 aa 换成 ZZZZ 后，选区内仍能命中后面的 aa
{
  const base = "xx aa aa yy";
  const scope0 = { start: 3, end: 8 };
  const { text, scope } = applyReplaces(base, scope0, [
    { start: 3, end: 5, rep: "ZZZZ" },
  ]);
  assertEqual(findNeedleInScope(text, "aa", scope).length, 1, "grow still one aa in scope");
}

// 编辑发生在钉住范围之前：整体平移
assertEqual(
  adjustScopeForReplacement({ start: 10, end: 20 }, 0, 2, ""),
  { start: 8, end: 18 },
  "shift when edit before pin"
);
assertEqual(
  adjustScopeForReplacement({ start: 2, end: 5 }, 10, 12, "ab"),
  { start: 2, end: 5 },
  "unchanged when edit after pin"
);

if (failed) {
  process.exit(1);
}
console.log("\nall passed");