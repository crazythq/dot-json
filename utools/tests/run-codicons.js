"use strict";
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const root = path.join(__dirname, "..", "assets", "codicons");
const required = [
  "arrow-up.svg",
  "arrow-down.svg",
  "chevron-right.svg",
  "chevron-down.svg",
  "list-selection.svg",
  "replace.svg",
  "replace-all.svg",
  "close.svg",
  "LICENSE",
];

let failed = 0;
function ok(cond, name) {
  if (!cond) {
    failed += 1;
    console.error("FAIL", name);
    return;
  }
  console.log("ok  ", name);
}

required.forEach(function (name) {
  const p = path.join(root, name);
  ok(fs.existsSync(p), "utools has " + name);
  if (!name.endsWith(".svg")) return;
  const text = fs.readFileSync(p, "utf8");
  ok(text.includes("<svg") && text.includes("xmlns"), name + " is svg xml");
});

const macRoot = path.join(__dirname, "..", "..", "mac", "Sources", "DotJSON", "Resources", "Codicons");
required.forEach(function (name) {
  ok(fs.existsSync(path.join(macRoot, name)), "mac has " + name);
});

// Same bytes as utools ↔ mac for each svg
required.filter((n) => n.endsWith(".svg")).forEach(function (name) {
  const a = fs.readFileSync(path.join(root, name));
  const b = fs.readFileSync(path.join(macRoot, name));
  ok(crypto.createHash("sha256").update(a).digest("hex") === crypto.createHash("sha256").update(b).digest("hex"), name + " mac utools match");
});

const html = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");
ok(!html.includes("mask-image:"), "index.html does not use css mask for codicons");
ok(html.includes('src="assets/codicons/arrow-up.svg"'), "index.html img references official svg");

const pkg = fs.readFileSync(
  path.join(__dirname, "..", "..", "mac", "Package.swift"),
  "utf8"
);
ok(pkg.includes('.copy("Resources/Codicons")'), "Package.swift copies Codicons folder");
ok(!pkg.includes("exclusions:"), "Package.swift avoids process exclusions API");
ok(!pkg.includes('.process("Resources")'), "Package.swift does not process whole Resources tree");

if (failed) process.exit(1);
console.log("\nall passed");