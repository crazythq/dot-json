"use strict";

const path = require("path");
const { createGrantSet } = require("../../utools/lib/granted-paths.js");

let failed = 0;
function assert(cond, name) {
  if (!cond) {
    failed += 1;
    console.error("FAIL", name);
    return;
  }
  console.log("ok  ", name);
}

function posixGrants(homedir) {
  return createGrantSet({
    pathApi: path.posix,
    homedir: homedir || "/Users/me",
    maxEntries: 20,
  });
}

const grants = posixGrants();
assert(grants.add("/tmp/a.json") === true, "file path can be granted");
assert(grants.resolve("/tmp/a.json") === "/tmp/a.json", "granted path resolves");
assert(grants.resolve("/tmp/a.json/") === "/tmp/a.json", "trailing slash matches granted file");
assert(grants.resolve("/tmp/other.json") === null, "ungranted file rejected");
assert(grants.resolve("/tmp/a.json.bak") === null, "prefix sibling rejected");
assert(grants.resolve("/tmp/a/b.json") === null, "child of granted file rejected");
assert(grants.add("/tmp/../etc/passwd") === false, "dotdot path rejected");
assert(grants.resolve("/etc/passwd") === null, "dotdot does not grant the normalized target");
assert(grants.add("/tmp/a.json\0") === false, "nul path rejected");
assert(grants.add("tmp/a.json") === false, "relative path rejected");
assert(grants.add("/") === false, "filesystem root rejected");
assert(grants.add("/Users/me") === false, "home directory rejected");
assert(grants.add("/Users/me/") === false, "home with trailing slash rejected");
assert(grants.resolve("/Users/me") === null, "home is not granted");
assert(grants.add("/Users/me/.ssh/id_rsa") === true, "file inside home can be granted explicitly");

const limited = createGrantSet({
  pathApi: path.posix,
  homedir: "/Users/me",
  maxEntries: 2,
});
assert(limited.add("/tmp/1.json") === true, "cap first");
assert(limited.add("/tmp/2.json") === true, "cap second");
assert(limited.add("/tmp/3.json") === true, "cap third");
assert(limited.resolve("/tmp/1.json") === null, "oldest grant evicted");
assert(limited.resolve("/tmp/3.json") === "/tmp/3.json", "newest grant kept");

const loaded = posixGrants();
loaded.load(["/Users/me", "/", "/tmp/kept.json", "relative.json", "/tmp/../etc/passwd"]);
assert(loaded.resolve("/tmp/kept.json") === "/tmp/kept.json", "load keeps a file path");
assert(loaded.resolve("/Users/me") === null, "load skips home");
assert(loaded.resolve("/") === null, "load skips root");
assert(loaded.resolve("/etc/passwd") === null, "load skips dotdot");

const win = createGrantSet({
  pathApi: path.win32,
  homedir: "C:\\Users\\me",
  maxEntries: 20,
});
assert(win.add("C:\\") === false, "drive root rejected");
assert(win.add("C:") === false, "bare drive rejected");
assert(win.add("C:\\Users\\me") === false, "windows home rejected");
assert(win.add("C:\\Users\\me\\") === false, "windows home trailing slash rejected");
assert(win.add("C:\\Users\\me\\a.json") === true, "windows file inside home granted");
assert(win.resolve("C:\\Users\\me\\a.json") === "C:\\Users\\me\\a.json", "windows file resolves");
assert(win.resolve("D:\\secret.txt") === null, "other drive file not granted");

if (failed) process.exit(1);
console.log("\nall passed");
