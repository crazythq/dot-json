/**
 * DotJSON uTools preload。
 * 打开/保存对话框和文件读写都在 lib/plugin-services.js：
 * 路径只来自对话框或 onPluginEnter 的 files，登记后才允许读写。
 */
const fs = require("fs");
const path = require("path");
const os = require("os");
const { clipboard } = require("electron");
const { createServices } = require("./lib/plugin-services.js");

window.services = createServices({
  fs: fs,
  path: path,
  clipboard: clipboard,
  utools: typeof utools !== "undefined" ? utools : {},
  homedir: os.homedir(),
});

const mcp = require("./lib/mcp-tools.js");
const { createPresenter } = require("./lib/mcp-present.js");

const presenter = createPresenter(typeof utools !== "undefined" ? utools : {});
window.services.takePendingDiff = function () {
  return presenter.take();
};

function registerPlain(name, fn) {
  if (typeof utools === "undefined" || typeof utools.registerTool !== "function") return;
  utools.registerTool(name, function (params) {
    return fn(params || {});
  });
}

registerPlain("json_format", mcp.jsonFormat);
registerPlain("json_minify", mcp.jsonMinify);
registerPlain("json_repair", mcp.jsonRepair);
registerPlain("json_to_python", mcp.jsonToPython);
registerPlain("python_to_json", mcp.pythonToJson);
registerPlain("jsonl_parse", mcp.jsonlParse);

if (typeof utools !== "undefined" && typeof utools.registerTool === "function") {
  utools.registerTool("json_diff", async function (params) {
    const result = mcp.jsonDiff(params || {});
    const body = result.body;
    if (!result.show) {
      body.presented = false;
      return body;
    }
    try {
      const source = params || {};
      await presenter.present({
        leftText: body.left && body.left.repaired ? body.left.text : source.left,
        rightText: body.right && body.right.repaired ? body.right.text : source.right,
        repairedLeft: !!(body.left && body.left.repaired),
        repairedRight: !!(body.right && body.right.repaired),
        rowCount: body.rows ? body.rows.length : 0,
      });
      body.presented = true;
    } catch (err) {
      body.presented = false;
      body.presentError = err && err.message ? err.message : String(err);
    }
    return body;
  });
}
