"use strict";

const DEFAULT_WAIT_MS = 4000;

function delay(ms) {
  return new Promise(function (resolve) {
    setTimeout(resolve, ms);
  });
}

function createPresenter(utoolsApi, options) {
  const waitMs = options && typeof options.waitMs === "number" ? options.waitMs : DEFAULT_WAIT_MS;
  let pending = null;

  function take() {
    const current = pending;
    pending = null;
    return current;
  }

  function showIfReady() {
    if (typeof window.showDotJSONDiff !== "function") return false;
    const waiting = take();
    if (waiting) window.showDotJSONDiff(waiting);
    return true;
  }

  function bringPluginForward() {
    return !!(
      utoolsApi &&
      typeof utoolsApi.redirect === "function" &&
      utoolsApi.redirect("dotjson") === true
    );
  }

  async function present(payload) {
    pending = payload;
    showIfReady();
    const opened = bringPluginForward();
    if (showIfReady()) return;
    if (!opened) {
      pending = null;
      throw new Error("当前环境无法打开对比面板");
    }
    const started = Date.now();
    while (Date.now() - started < waitMs) {
      if (showIfReady()) return;
      await delay(20);
    }
  }

  return { present: present, take: take };
}

module.exports = { createPresenter: createPresenter };
