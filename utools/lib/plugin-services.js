/**
 * preload 使用的本地能力。
 * 可读可写的路径只能来自打开/保存对话框，或 onPluginEnter 的 files。
 */
const { createGrantSet } = require("./granted-paths.js");
const { createSessionGuard } = require("./session-guard.js");

const SESSION_FILE = "session-v1.json";
const GRANTS_FILE = "granted-paths-v1.json";
const FILE_FILTERS = [
  { name: "JSON / JSONL", extensions: ["json", "jsonl"] },
  { name: "All Files", extensions: ["*"] },
];

function isJsonFilePath(filePath, pathApi) {
  if (typeof filePath !== "string" || !filePath) return false;
  const base = pathApi.basename(filePath.split("\\").join("/")).toLowerCase();
  return base.endsWith(".json") || base.endsWith(".jsonl");
}

function basenameOnly(value, pathApi) {
  if (typeof value !== "string" || !value || value.includes("\0")) return "";
  const unified = value.split("\\").join("/");
  const base = pathApi.basename(unified);
  if (!base || base === "." || base === ".." || base.includes("/") || base.includes("\0")) {
    return "";
  }
  return base;
}

function createServices(deps) {
  const options = deps || {};
  const fsApi = options.fs;
  const pathApi = options.path;
  const utoolsApi = options.utools || {};
  const clipboardApi = options.clipboard || {
    readText() {
      return "";
    },
    writeText() {},
  };
  const grantSet = createGrantSet({
    pathApi: pathApi,
    homedir: options.homedir || "",
    maxEntries: options.maxGrants,
  });
  const sessionGuard = createSessionGuard(options.maxSessionChars);
  const dataPath =
    typeof utoolsApi.getPluginLocalDataPath === "function" ? utoolsApi.getPluginLocalDataPath() : "";
  const sessionFile = dataPath ? pathApi.join(dataPath, SESSION_FILE) : "";
  const grantsFile = dataPath ? pathApi.join(dataPath, GRANTS_FILE) : "";

  let enteredListener = null;
  let pendingEntered = null;
  let actionListener = null;
  let pendingAction = null;
  let sessionProblem = null;

  function readOptional(filePath) {
    if (!filePath) return null;
    try {
      return fsApi.readFileSync(filePath, "utf8");
    } catch (_err) {
      return null;
    }
  }

  /**
   * 原子写：先写同目录临时文件再 rename。进程被杀或磁盘写满时原文件保持完整。
   * 尽力保留原文件权限（rename 会替换 inode）。
   */
  function atomicWrite(filePath, text) {
    const dir = pathApi.dirname(filePath);
    const tmp = pathApi.join(
      dir,
      "." + pathApi.basename(filePath) + "." + Math.random().toString(36).slice(2) + ".tmp"
    );
    let mode = null;
    if (typeof fsApi.statSync === "function") {
      try {
        mode = fsApi.statSync(filePath).mode;
      } catch (_err) {
        mode = null;
      }
    }
    fsApi.writeFileSync(tmp, text, "utf8");
    if (mode != null && typeof fsApi.chmodSync === "function") {
      try {
        fsApi.chmodSync(tmp, mode);
      } catch (_err) {
        /* 权限保留尽力而为 */
      }
    }
    fsApi.renameSync(tmp, filePath);
  }

  function persistGrants() {
    if (!grantsFile) return;
    atomicWrite(grantsFile, JSON.stringify(grantSet.list()));
  }

  function loadGrants() {
    const raw = readOptional(grantsFile);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw);
      grantSet.load(parsed);
    } catch (_err) {
      /* 授权清单损坏时从空集合开始 */
    }
  }

  function grantFilePath(filePath) {
    const added = grantSet.add(filePath);
    if (!added) return null;
    persistGrants();
    return grantSet.resolve(filePath);
  }

  function deliverEntered(files) {
    if (typeof enteredListener === "function") {
      pendingEntered = null;
      enteredListener(files);
      return;
    }
    pendingEntered = files;
  }

  function takeEnteredFiles(action) {
    const payload = action && action.payload;
    const type = action && action.type;
    const code = action && action.code;
    const isFiles = type === "files" || code === "dotjson-file";
    if (!isFiles || !Array.isArray(payload)) return;
    const granted = [];
    payload.forEach(function (file) {
      if (!file || file.isFile !== true || file.isDirectory === true) return;
      if (!isJsonFilePath(file.path, pathApi)) return;
      const resolved = grantFilePath(file.path);
      if (!resolved || !isJsonFilePath(resolved, pathApi)) return;
      granted.push({ path: resolved, name: pathApi.basename(resolved) });
    });
    deliverEntered(granted);
  }

  function handleEnter(action) {
    takeEnteredFiles(action);
    if (typeof actionListener === "function") {
      pendingAction = null;
      actionListener(action);
      return;
    }
    pendingAction = action;
  }

  loadGrants();

  if (typeof utoolsApi.onPluginEnter === "function") {
    utoolsApi.onPluginEnter(handleEnter);
  }

  return {
    openJsonFiles() {
      if (typeof utoolsApi.showOpenDialog !== "function") {
        throw new Error("当前环境不支持打开文件");
      }
      const picked = utoolsApi.showOpenDialog({
        title: "打开 JSON / JSONL 文件",
        properties: ["openFile", "multiSelections"],
        filters: FILE_FILTERS,
      });
      if (!Array.isArray(picked) || !picked.length) return [];
      const granted = [];
      picked.forEach(function (filePath) {
        const resolved = grantFilePath(filePath);
        if (resolved) granted.push(resolved);
      });
      return granted;
    },

    saveTextFile(request) {
      if (typeof utoolsApi.showSaveDialog !== "function") {
        throw new Error("当前环境不支持保存文件");
      }
      const body = request || {};
      const defaultName = basenameOnly(body.defaultPath, pathApi) || "untitled.json";
      const title = typeof body.title === "string" && body.title ? body.title : "保存";
      const saved = utoolsApi.showSaveDialog({
        title: title,
        defaultPath: defaultName,
        filters: FILE_FILTERS,
      });
      if (!saved) return null;
      const resolved = grantFilePath(saved);
      if (!resolved) throw new Error("路径未授权");
      atomicWrite(resolved, String(body.content ?? ""));
      return resolved;
    },

    readGrantedText(filePath) {
      const resolved = grantSet.resolve(filePath);
      if (!resolved) throw new Error("路径未授权");
      return fsApi.readFileSync(resolved, "utf8");
    },

    writeGrantedText(filePath, content) {
      const resolved = grantSet.resolve(filePath);
      if (!resolved) throw new Error("路径未授权");
      atomicWrite(resolved, String(content ?? ""));
    },

    onEnteredFiles(listener) {
      enteredListener = listener;
      if (pendingEntered && typeof listener === "function") {
        const batch = pendingEntered;
        pendingEntered = null;
        listener(batch);
      }
    },

    onPluginAction(listener) {
      actionListener = listener;
      if (pendingAction && typeof listener === "function") {
        const action = pendingAction;
        pendingAction = null;
        listener(action);
      }
    },

    sessionProblem() {
      return sessionProblem;
    },

    readClipboard() {
      return clipboardApi.readText() || "";
    },

    writeClipboard(text) {
      clipboardApi.writeText(String(text ?? ""));
      return true;
    },

    readSession() {
      if (!sessionFile) {
        sessionProblem = "missing";
        return null;
      }
      const raw = readOptional(sessionFile);
      sessionProblem = sessionGuard.classify(raw);
      return sessionProblem === "ok" ? raw : null;
    },

    writeSession(content) {
      if (!sessionFile) return;
      const existing = readOptional(sessionFile);
      if (sessionGuard.classify(existing) === "too-large") {
        sessionProblem = "too-large";
        throw new Error("会话内容过大");
      }
      const text = sessionGuard.prepareWrite(content);
      atomicWrite(sessionFile, text);
      sessionProblem = "ok";
    },
  };
}

module.exports = { createServices };
