"use strict";

const fs = require("fs");
const path = require("path");
const { createServices } = require("../../utools/lib/plugin-services.js");
const mainSource = fs.readFileSync(path.join(__dirname, "../../utools/app/main.js"), "utf8");

let failed = 0;
function assert(cond, name) {
  if (!cond) {
    failed += 1;
    console.error("FAIL", name);
    return;
  }
  console.log("ok  ", name);
}

assert(mainSource.indexOf("utools.onPluginEnter") < 0, "page does not register utools.onPluginEnter");
assert(mainSource.indexOf("onPluginAction") >= 0, "page receives enter events from services");

function createFakeFs(initial) {
  const data = Object.assign({}, initial || {});
  const writes = [];
  const renames = [];
  const chmods = [];
  return {
    data: data,
    writes: writes,
    renames: renames,
    chmods: chmods,
    existsSync(filePath) {
      return Object.prototype.hasOwnProperty.call(data, filePath);
    },
    readFileSync(filePath) {
      if (!Object.prototype.hasOwnProperty.call(data, filePath)) {
        const err = new Error("ENOENT: " + filePath);
        err.code = "ENOENT";
        throw err;
      }
      return data[filePath];
    },
    writeFileSync(filePath, content) {
      const text = String(content);
      data[filePath] = text;
      writes.push({ path: filePath, content: text });
    },
    statSync(filePath) {
      if (!Object.prototype.hasOwnProperty.call(data, filePath)) {
        const err = new Error("ENOENT: " + filePath);
        err.code = "ENOENT";
        throw err;
      }
      return { mode: 0o100644 };
    },
    chmodSync(filePath, mode) {
      chmods.push({ path: filePath, mode: mode });
    },
    renameSync(from, to) {
      if (!Object.prototype.hasOwnProperty.call(data, from)) {
        const err = new Error("ENOENT: " + from);
        err.code = "ENOENT";
        throw err;
      }
      data[to] = data[from];
      delete data[from];
      renames.push({ from: from, to: to });
    },
  };
}

function createHarness(options) {
  const opts = options || {};
  const fs = opts.fs || createFakeFs();
  const dialog = {
    openResult: opts.openResult,
    saveResult: opts.saveResult,
    openOptions: null,
    saveOptions: null,
  };
  let enterHandler = null;
  const clipboard = {
    value: "",
    readText() {
      return this.value;
    },
    writeText(text) {
      this.value = String(text);
    },
  };
  const utools = {
    getPluginLocalDataPath() {
      return "/plugin-data";
    },
    showOpenDialog(options) {
      dialog.openOptions = options;
      return dialog.openResult;
    },
    showSaveDialog(options) {
      dialog.saveOptions = options;
      return dialog.saveResult;
    },
    onPluginEnter(handler) {
      enterHandler = handler;
    },
  };
  const services = createServices({
    fs: fs,
    path: path.posix,
    clipboard: clipboard,
    utools: utools,
    homedir: "/Users/me",
    maxSessionChars: opts.maxSessionChars || 128,
    maxGrants: opts.maxGrants || 20,
  });
  return {
    fs: fs,
    dialog: dialog,
    services: services,
    enter(action) {
      enterHandler(action);
    },
  };
}

const hidden = ["readTextFile", "writeTextFile", "readFile", "writeFile", "grantPath", "grant"];
const probe = createHarness();
hidden.forEach(function (name) {
  assert(typeof probe.services[name] !== "function", name + " is not exposed");
});

let sshReads = 0;
const blocked = createHarness({
  fs: createFakeFs({
    "/Users/me/.ssh/id_rsa": "PRIVATE",
    "/Users/me/.bash_profile": "old",
  }),
});
const originalRead = blocked.fs.readFileSync;
blocked.fs.readFileSync = function (filePath) {
  if (filePath === "/Users/me/.ssh/id_rsa") sshReads += 1;
  return originalRead.call(blocked.fs, filePath);
};
let threwRead = false;
try {
  blocked.services.readGrantedText("/Users/me/.ssh/id_rsa");
} catch (_err) {
  threwRead = true;
}
assert(threwRead, "ungranted read throws");
assert(sshReads === 0, "ungranted read does not touch the file");

let threwWrite = false;
try {
  blocked.services.writeGrantedText("/Users/me/.bash_profile", "pwned");
} catch (_err) {
  threwWrite = true;
}
assert(threwWrite, "ungranted write throws");
assert(blocked.fs.data["/Users/me/.bash_profile"] === "old", "ungranted write does not change the file");

const opened = createHarness({
  fs: createFakeFs({
    "/tmp/a.json": "{\"a\":1}",
    "/Users/me": "not-a-file",
    "/": "root",
  }),
  openResult: ["/tmp/a.json", "/Users/me", "/", "/tmp/../etc/passwd"],
});
const openedPaths = opened.services.openJsonFiles("/Users/me/.ssh/id_rsa");
assert(opened.dialog.openOptions.properties.indexOf("openFile") >= 0, "open dialog is openFile");
assert(
  opened.dialog.openOptions.properties.indexOf("openDirectory") < 0,
  "open dialog is not openDirectory"
);
assert(openedPaths.length === 1 && openedPaths[0] === "/tmp/a.json", "dialog grants only the file");
assert(opened.services.readGrantedText("/tmp/a.json") === "{\"a\":1}", "granted dialog file can be read");
let homeRead = false;
try {
  opened.services.readGrantedText("/Users/me");
} catch (_err) {
  homeRead = true;
}
assert(homeRead, "dialog cannot grant home");
let rootRead = false;
try {
  opened.services.readGrantedText("/");
} catch (_err) {
  rootRead = true;
}
assert(rootRead, "dialog cannot grant root");

const saved = createHarness({
  saveResult: "/tmp/saved.json",
});
const savedPath = saved.services.saveTextFile({
  title: "另存为",
  defaultPath: "/Users/me/.ssh/id_rsa",
  content: "{\"ok\":true}",
});
assert(saved.dialog.saveOptions.defaultPath === "id_rsa", "save dialog receives a file name only");
assert(saved.dialog.saveOptions.defaultPath.indexOf("/") < 0, "save dialog default is not absolute");
assert(savedPath === "/tmp/saved.json", "save returns the dialog path");
assert(saved.fs.data["/tmp/saved.json"] === "{\"ok\":true}", "save writes the dialog path");
assert(saved.fs.data["/Users/me/.ssh/id_rsa"] == null, "save does not write the renderer path");
assert(
  saved.services.readGrantedText("/tmp/saved.json") === "{\"ok\":true}",
  "dialog save path stays granted"
);
assert(
  saved.fs.renames.some(function (r) {
    return r.to === "/tmp/saved.json";
  }),
  "save is atomic: temp file renamed onto the target"
);
assert(
  Object.keys(saved.fs.data).every(function (p) {
    return !p.endsWith(".tmp");
  }),
  "save leaves no temp file behind"
);

const enteredFs = createFakeFs({
  "/tmp/from-enter.json": "[1]",
  "/tmp/dir": "nope",
  "/Users/me/.ssh/id_rsa": "PRIVATE",
});
const entered = createHarness({ fs: enteredFs });
let enteredBatch = null;
entered.services.onEnteredFiles(function (files) {
  enteredBatch = files;
});
entered.enter({
  code: "dotjson-file",
  type: "files",
  payload: [
    { path: "/tmp/from-enter.json", name: "from-enter.json", isFile: true },
    { path: "/tmp/dir", name: "dir", isFile: false, isDirectory: true },
    { path: "/Users/me/.ssh/id_rsa", name: "id_rsa.json", isFile: true },
  ],
});
assert(
  enteredBatch && enteredBatch.length === 1 && enteredBatch[0].path === "/tmp/from-enter.json",
  "plugin enter grants json files only"
);
assert(
  entered.services.readGrantedText("/tmp/from-enter.json") === "[1]",
  "entered file can be read"
);
let dirRead = false;
try {
  entered.services.readGrantedText("/tmp/dir");
} catch (_err) {
  dirRead = true;
}
assert(dirRead, "entered directory is not granted");
let sshRead = false;
try {
  entered.services.readGrantedText("/Users/me/.ssh/id_rsa");
} catch (_err) {
  sshRead = true;
}
assert(sshRead, "non-json path is not granted");

const emptyEnter = createHarness({
  fs: createFakeFs({ "/tmp/notes.txt": "text" }),
});
let emptyBatch = null;
emptyEnter.services.onEnteredFiles(function (files) {
  emptyBatch = files;
});
emptyEnter.enter({
  code: "dotjson-file",
  type: "files",
  payload: [{ path: "/tmp/notes.txt", name: "notes.json", isFile: true }],
});
assert(Array.isArray(emptyBatch) && emptyBatch.length === 0, "non-json file enter notifies an empty list");

const forwarded = createHarness({
  fs: createFakeFs({ "/tmp/kept.json": "{\"k\":1}" }),
});
let pageAction = null;
forwarded.services.onPluginAction(function (action) {
  pageAction = action;
});
forwarded.enter({
  code: "dotjson-file",
  type: "files",
  payload: [{ path: "/tmp/kept.json", name: "kept.json", isFile: true }],
});
assert(pageAction && pageAction.code === "dotjson-file", "page receives the enter action");
assert(forwarded.services.readGrantedText("/tmp/kept.json") === "{\"k\":1}", "file enter still grants json");

const lateAction = createHarness();
lateAction.enter({ code: "dotjson-text", type: "over", payload: "hi" });
let latePayload = null;
lateAction.services.onPluginAction(function (action) {
  latePayload = action && action.payload;
});
assert(latePayload === "hi", "enter before page listener is delivered");

const early = createHarness({
  fs: createFakeFs({ "/tmp/early.json": "{}" }),
});
early.enter({
  code: "dotjson-file",
  type: "files",
  payload: [{ path: "/tmp/early.json", name: "early.json", isFile: true }],
});
let earlyBatch = null;
early.services.onEnteredFiles(function (files) {
  earlyBatch = files;
});
assert(earlyBatch && earlyBatch[0].path === "/tmp/early.json", "enter before listener is delivered");

const sessionFs = createFakeFs();
const session = createHarness({ fs: sessionFs, maxSessionChars: 16 });
session.services.writeSession("{\"tabs\":[]}");
assert(session.services.readSession() === "{\"tabs\":[]}", "valid session roundtrips");
let badJson = false;
try {
  session.services.writeSession("{");
} catch (_err) {
  badJson = true;
}
assert(badJson, "invalid session json rejected");
assert(session.services.readSession() === "{\"tabs\":[]}", "rejected write keeps previous session");
let tooBig = false;
try {
  session.services.writeSession(JSON.stringify({ text: "0123456789abcdef" }));
} catch (_err) {
  tooBig = true;
}
assert(tooBig, "oversized session rejected");
const largeFs = createFakeFs();
const large = createHarness({ fs: largeFs, maxSessionChars: 16 });
const largeBody = JSON.stringify({ text: "0123456789abcdef" });
largeFs.data["/plugin-data/session-v1.json"] = largeBody;
assert(large.services.readSession() === null, "oversized existing session reads as null");
assert(large.services.sessionProblem() === "too-large", "oversized session is reported");
let keptLarge = false;
try {
  large.services.writeSession("{\"tabs\":[]}");
} catch (_err) {
  keptLarge = true;
}
assert(keptLarge, "oversized session is not overwritten");
assert(largeFs.data["/plugin-data/session-v1.json"] === largeBody, "oversized session bytes stay on disk");
sessionFs.data["/plugin-data/session-v1.json"] = "{bad";
assert(session.services.readSession() === null, "corrupt session reads as null");
sessionFs.readFileSync = function () {
  throw new Error("disk");
};
assert(session.services.readSession() === null, "session read failure returns null");

const persistedFs = createFakeFs({ "/tmp/again.json": "BODY" });
const first = createHarness({ fs: persistedFs, openResult: ["/tmp/again.json"] });
first.services.openJsonFiles();
const second = createHarness({ fs: persistedFs });
assert(second.services.readGrantedText("/tmp/again.json") === "BODY", "grants persist across reloads");
let foreign = false;
try {
  second.services.readGrantedText("/tmp/foreign.json");
} catch (_err) {
  foreign = true;
}
assert(foreign, "persisted grants do not allow other paths");

const poisoned = createFakeFs({
  "/plugin-data/granted-paths-v1.json": JSON.stringify(["/Users/me", "/tmp/ok.json"]),
  "/tmp/ok.json": "ok",
  "/Users/me": "home",
});
const poisonedServices = createHarness({ fs: poisoned });
assert(poisonedServices.services.readGrantedText("/tmp/ok.json") === "ok", "persisted file grant loads");
let poisonedHome = false;
try {
  poisonedServices.services.readGrantedText("/Users/me");
} catch (_err) {
  poisonedHome = true;
}
assert(poisonedHome, "persisted home grant is ignored");

if (failed) process.exit(1);
console.log("\nall passed");
