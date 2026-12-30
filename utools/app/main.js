(() => {
  "use strict";

  const core = window.DotJSONCore;
  const Diff = window.DotJSONDiff;
  const JSONL = window.DotJSONL;
  const Doc = window.DotJSONDocument;
  const Pref = window.DotJSONPreferences;
  const WS = window.DotJSONWorkspace;
  const py = window.DotJSONPython;
  const treeEdit = window.DotJSONTreeEdit;
  const services = window.services;

  let ws = WS.create();
  WS.ensureTab(ws);
  let prefs = Pref.create({});
  function pluginServices() {
    if (typeof services === "undefined" || !services) return null;
    return services;
  }

  let sessionWriteTimer = null;
  let pluginReady = false;
  let pendingPluginEnter = null;
  let pendingEnteredFiles = null;
  let deferMcpDiff = false;
  const RECENT_KEY = "dotjson.recentFiles";

  const els = {
    editor: document.getElementById("editor"),
    editorHighlight: document.getElementById("editor-highlight"),
    editorGutter: document.getElementById("editor-gutter"),
    tree: document.getElementById("tree"),
    status: document.getElementById("status"),
    treeSearch: document.getElementById("tree-search"),
    searchCount: document.getElementById("search-count"),
    editorSearch: document.getElementById("editor-search"),
    editorSearchCount: document.getElementById("editor-search-count"),
    menu: document.getElementById("context-menu"),
    tabMenu: document.getElementById("tab-context-menu"),
    recentMenu: document.getElementById("recent-menu"),
    btnRecent: document.getElementById("btn-recent"),
    tabList: document.getElementById("tab-list"),
    splitter: document.getElementById("splitter"),
    editorPane: document.querySelector(".pane-editor"),
    diffPanel: document.getElementById("diff-panel"),
    diffLeftSelect: document.getElementById("diff-left-select"),
    diffRightSelect: document.getElementById("diff-right-select"),
    diffLeftText: document.getElementById("diff-left-text"),
    diffRightText: document.getElementById("diff-right-text"),
    diffRows: document.getElementById("diff-rows"),
    jsonlBar: document.getElementById("jsonl-bar"),
    jsonlPos: document.getElementById("jsonl-pos"),
    jsonlAccordion: document.getElementById("jsonl-accordion"),
    treeHost: document.getElementById("tree-host"),
    settingsPanel: document.getElementById("settings-panel"),
    settingsDefaultIndent: document.getElementById("settings-default-indent"),
    settingsAutoFormat: document.getElementById("settings-auto-format"),
  };

  let pendingExpansionText = null;
  const editorFindHistory =
    globalThis.DotJSONFindHistory && typeof DotJSONFindHistory.createFindHistory === "function"
      ? DotJSONFindHistory.createFindHistory(30)
      : null;

  function pushEditorFindHistory(query) {
    if (!editorFindHistory) return;
    const q = query == null ? "" : String(query);
    if (!q) return;
    editorFindHistory.push(q);
  }

  function stepEditorFindHistory(delta) {
    const findInput = document.getElementById("find-input");
    if (!editorFindHistory || !findInput) return;
    const result = editorFindHistory.step(delta, findInput.value);
    findInput.value = result.value;
    applyEditorSearch(editorSearchValue(), { silent: true });
    state.editorSearchApplied = editorSearchValue();
  }
  function editorSearchValue() {
    const el = document.getElementById("find-input") || els.editorSearch;
    return el ? String(el.value || "") : "";
  }
  function setEditorSearchValue(v) {
    const el = document.getElementById("find-input") || els.editorSearch;
    if (el) el.value = v == null ? "" : String(v);
  }
  function editorSearchCountEl() {
    return document.getElementById("find-count") || els.editorSearchCount;
  }
  function afterFindBarLayoutChange() {
    updateEditorLineNumbers();
    syncEditorHighlightScroll();
  }
  function editorFindBarVisible() {
    const bar = document.getElementById("editor-find-bar");
    return !!(bar && !bar.hidden);
  }

  // 关闭查找后再次打开算「重新开始」：编辑器里有选中文本就用它当查找词，否则查找框为空。
  // 只在查找条从关闭变为打开时调用；查找条已经开着时再按 Cmd/Ctrl+F 不改当前查找词。
  function restartEditorFindFromSelection() {
    const editor = els.editor;
    let selected = "";
    if (editor && editor.selectionEnd > editor.selectionStart) {
      selected = String(editor.value || "").slice(editor.selectionStart, editor.selectionEnd);
    }
    setEditorSearchValue(selected);
    state.editorSearchApplied = selected;
    applyEditorSearch(selected, { silent: true });
  }

  function showEditorFindBar() {
    const bar = document.getElementById("editor-find-bar");
    const wasHidden = !bar || bar.hidden;
    if (wasHidden) restartEditorFindFromSelection();
    if (bar) {
      bar.hidden = false;
      syncFindBarReplaceChrome();
    }
    requestAnimationFrame(afterFindBarLayoutChange);
  }
  function syncFindBarReplaceChrome() {
    const bar = document.getElementById("editor-find-bar");
    const expanded = !!(bar && bar.classList.contains("is-replace-open"));
    const expandIcon = document.querySelector(".find-expand-codicon");
    if (expandIcon && expandIcon instanceof HTMLImageElement) {
      expandIcon.src = expanded
        ? "assets/codicons/chevron-down.svg"
        : "assets/codicons/chevron-right.svg";
    }
    requestAnimationFrame(afterFindBarLayoutChange);
  }

  function hideEditorFindBar() {
    const bar = document.getElementById("editor-find-bar");
    if (bar) {
      bar.hidden = true;
      bar.classList.remove("is-replace-open");
    }
    // 关闭按钮和 Esc 都走这里：清掉待执行的输入防抖、查找词和匹配，匹配高亮随之消失。
    clearTimeout(state.editorSearchTimer);
    setEditorSearchValue("");
    state.editorSearchApplied = "";
    state.editorMatches = [];
    state.editorMatchIndex = -1;
    updateEditorSearchCount();
    updateEditorHighlights();
    // 同时清掉本标签保存的查找词，避免切走再切回时 restoreSearchFromDoc 把旧词和高亮带回来。
    const doc = activeDoc();
    if (doc) doc.editorSearchQuery = "";
    state.editorFindSelectionScope = null;
    const selBtn = document.getElementById("find-selection");
    if (selBtn) selBtn.classList.remove("is-on");
    if (els.editor) els.editor.focus();
    requestAnimationFrame(afterFindBarLayoutChange);
  }


  const state = {
    root: null,
    expanded: new Set(["0"]),
    selectedId: null,
    contextNodeId: null,
    tabMenuIndex: -1,
    renamingIndex: -1,
    renameDraft: "",
    renameCursor: null,
    renameShouldFocus: false,
    suppressRenameBlur: false,
    renameCancelOnBlur: false,
    pendingTabActivate: -1,
    pendingCloseFromRename: false,
    matches: [],
    matchIndex: -1,
    editorMatches: [],
    editorMatchIndex: -1,
    editorFindSelectionScope: null,
    searchTimer: null,
    editorSearchTimer: null,
    editorSearchApplied: "",
    treeSearchApplied: "",
    parseTimer: null,
    diffCompare: null,
    diffSelectedPath: null,
    diffCompareTimer: null,
    diffExternal: false,
  };

  function activeDoc() {
    return WS.activeDoc(ws);
  }

  /**
   * 按缩进写回时一律用设置对话框里的「默认缩进」。
   * 用户 2026-12-29：「不行，都要使用设置里的缩进」。
   * 已打开文档自己保存的 indentKey 不再参与格式化、转换、粘贴格式化、对比写回、树节点写回。
   * 参数 doc 保留，调用处不用改；这里故意不读它。
   */
  function indentKeyOf(doc) {
    void doc;
    return prefs.defaultIndent || "fourSpaces";
  }

  /**
   * 打开文件时写入、以及打开时自动格式化所用的缩进。
   * 同样只取设置里的缩进，不沿用已打开标签或被复用空标签上保存的 indentKey。
   */
  function indentKeyForOpen(filePath) {
    void filePath;
    return indentKeyOf(null);
  }


  function tabDisplayName(doc, index) {
    if (doc.title) return doc.title;
    if (doc.fileName) return doc.fileName;
    return "Untitled " + (index + 1);
  }

  function flushEditorToActiveDoc() {
    const doc = activeDoc();
    if (!doc) return;
    if (doc.jsonlMode) {
      flushJsonlRecordToBuffer();
      Doc.setText(doc, jsonlFullText(doc), {});
    } else {
      Doc.setText(doc, els.editor.value, {});
    }
    // 工具栏缩进下拉已去掉。这里只把正文写回当前文档，不改它的 indentKey。
  }

  function loadPreferences() {
    let storedIndent = null;
    let storedAutoFormat = true;
    if (window.utools && utools.dbStorage && typeof utools.dbStorage.getItem === "function") {
      try {
        storedIndent = utools.dbStorage.getItem(Pref.STORAGE_KEY_DEFAULT_INDENT);
      } catch (err) {
        storedIndent = null;
      }
      try {
        const rawAuto = utools.dbStorage.getItem(Pref.STORAGE_KEY_AUTO_FORMAT);
        if (rawAuto !== null && rawAuto !== undefined) storedAutoFormat = rawAuto;
      } catch (err) {
        storedAutoFormat = true;
      }
    }
    prefs = Pref.create({
      defaultIndent: storedIndent,
      autoFormat: storedAutoFormat,
    });
    const doc = activeDoc();
    if (doc && WS.isReusableEmpty(doc)) {
      Pref.applyToNewDoc(doc, prefs);
    }
  }

  function savePreferences() {
    if (!window.utools || !utools.dbStorage || typeof utools.dbStorage.setItem !== "function") {
      return;
    }
    try {
      utools.dbStorage.setItem(Pref.STORAGE_KEY_DEFAULT_INDENT, prefs.defaultIndent);
      utools.dbStorage.setItem(Pref.STORAGE_KEY_AUTO_FORMAT, !!prefs.autoFormat);
    } catch (err) {
      /* ignore */
    }
  }

  function jsonlFullText(doc) {
    if (!doc || !doc.jsonlMode || !Array.isArray(doc.jsonlMode.lines)) return "";
    const mode = doc.jsonlMode;
    const eol = mode.eol || "\n";
    const body = mode.lines
      .map(function (line) {
        return line.rawText;
      })
      .join(eol);
    // 保留原始尾随换行，避免写回时被清掉。
    if (typeof mode.source === "string" && /\r?\n$/.test(mode.source)) return body + eol;
    return body;
  }

  function syncJsonlDraftToDoc() {
    const doc = activeDoc();
    if (!doc || !doc.jsonlMode) return;
    const mode = doc.jsonlMode;
    const index = mode.recordIndex;
    if (index < 0 || index >= mode.lines.length) return;
    const draft = els.editor.value;
    mode.lines[index].rawText = draft;
    try {
      JSON.parse(draft);
      mode.lines[index].isValid = true;
    } catch (_err) {
      mode.lines[index].isValid = false;
    }
    Doc.setText(doc, jsonlFullText(doc), {});
    Doc.markDirty(doc);
  }

  function flushJsonlRecordToBuffer() {
    const doc = activeDoc();
    if (!doc || !doc.jsonlMode) return;
    const mode = doc.jsonlMode;
    const index = mode.recordIndex;
    if (index < 0 || index >= mode.lines.length) return;
    let nextText = els.editor.value;
    const line = mode.lines[index];
    try {
      nextText = core.minify(nextText);
      line.isValid = true;
    } catch (_err) {
      line.isValid = false;
    }
    if (line.rawText === nextText) {
      Doc.setText(doc, jsonlFullText(doc), {});
      return;
    }
    line.rawText = nextText;
    Doc.setText(doc, jsonlFullText(doc), {});
    Doc.markDirty(doc);
  }

  function clearJsonlMode(doc) {
    if (!doc) return;
    doc.jsonlMode = null;
    updateJsonlChrome();
  }

  function ensureTreeInHost() {
    if (!els.tree || !els.treeHost) return;
    if (els.tree.parentElement !== els.treeHost) {
      els.treeHost.appendChild(els.tree);
    }
    els.treeHost.hidden = false;
    if (els.jsonlAccordion) els.jsonlAccordion.hidden = true;
  }

  function renderJsonlList() {
    if (!els.jsonlAccordion) return;
    const doc = activeDoc();
    if (els.tree && els.treeHost && els.tree.parentElement !== els.treeHost) {
      els.treeHost.appendChild(els.tree);
    }
    els.jsonlAccordion.innerHTML = "";
    if (!doc || !doc.jsonlMode) {
      ensureTreeInHost();
      return;
    }
    els.jsonlAccordion.hidden = false;
    if (els.treeHost) els.treeHost.hidden = true;
    const mode = doc.jsonlMode;
    if (!mode.lines.length) {
      if (els.tree) els.jsonlAccordion.appendChild(els.tree);
      return;
    }
    mode.lines.forEach(function (line, index) {
      const open = index === mode.recordIndex;
      const item = document.createElement("div");
      item.className = "jsonl-acc-item" + (open ? " is-open" : "");
      item.dataset.index = String(index);

      const header = document.createElement("button");
      header.type = "button";
      header.className = "jsonl-acc-header" + (line.isValid ? "" : " is-invalid");
      header.title = line.rawText || "";

      const twistie = document.createElement("span");
      twistie.className = "jsonl-acc-twistie";
      twistie.textContent = open ? "▾" : "▸";

      const title = document.createElement("span");
      title.className = "jsonl-acc-title";
      title.textContent = "#" + (index + 1) + " " + String(line.rawText || "").slice(0, 100);

      header.appendChild(twistie);
      header.appendChild(title);
      header.addEventListener("click", function () {
        if (index === mode.recordIndex) return;
        showJsonlRecord(index);
      });

      const body = document.createElement("div");
      body.className = "jsonl-acc-body";
      if (open && els.tree) {
        body.appendChild(els.tree);
      }

      item.appendChild(header);
      item.appendChild(body);
      els.jsonlAccordion.appendChild(item);
    });
  }

  function currentEditorOrDocText(doc) {
    if (doc && doc.jsonlMode) return jsonlFullText(doc);
    if (els.editor && document.activeElement === els.editor) {
      return els.editor.value == null ? "" : String(els.editor.value);
    }
    if (doc && doc.rawText != null) return String(doc.rawText);
    return els.editor ? String(els.editor.value || "") : "";
  }

  function isJsonlContext(doc) {
    if (!doc) return false;
    if (doc.jsonlMode) return true;
    if (isJsonlFileName(doc.fileName) || isJsonlFileName(doc.filePath)) return true;
    return looksLikeJsonl(currentEditorOrDocText(doc));
  }

  function updateJsonlChrome() {
    const doc = activeDoc();
    const browsing = !!(doc && doc.jsonlMode);
    const showBar = browsing || isJsonlContext(doc);
    const browseControls = document.getElementById("jsonl-browse-controls");
    const fullControls = document.getElementById("jsonl-full-controls");
    if (els.jsonlBar) els.jsonlBar.hidden = !showBar;
    if (browseControls) browseControls.hidden = !browsing;
    if (fullControls) fullControls.hidden = browsing || !showBar;
    if (!browsing) {
      ensureTreeInHost();
      return;
    }
    const mode = doc.jsonlMode;
    const total = mode.lines.length;
    const pos = total ? mode.recordIndex + 1 : 0;
    if (els.jsonlPos) els.jsonlPos.textContent = pos + " / " + total;
    renderJsonlList();
  }

  function showJsonlRecord(index, opts) {
    const options = opts || {};
    const doc = activeDoc();
    if (!doc || !doc.jsonlMode) return;
    const mode = doc.jsonlMode;
    if (!mode.lines.length) {
      els.editor.value = "";
      Doc.setText(doc, "", {});
      updateEditorLineNumbers();
      updateJsonlChrome();
      refreshTree();
      return;
    }
    if (!options.skipFlush) flushJsonlRecordToBuffer();
    let next = index;
    if (next < 0) next = 0;
    if (next >= mode.lines.length) next = mode.lines.length - 1;
    mode.recordIndex = next;
    const line = mode.lines[next];
    let text = line.rawText;
    if (line.isValid) {
      try {
        text = core.format(line.rawText, indentKeyOf(doc));
      } catch (_err) {
        text = line.rawText;
      }
    }
    els.editor.value = text;
    Doc.setText(doc, jsonlFullText(doc), {});
    updateDirtyMark();
    updateEditorLineNumbers();
    updateJsonlChrome();
    // 切换 JSONL 当前条：保留展开状态（v1.1.8）
    state.selectedId = null;
    refreshTree();
    if (!line.isValid) {
      setStatus("第 " + (next + 1) + " 条记录不是合法 JSON", "error");
    } else if (!options.silent) {
      setStatus("JSONL " + (next + 1) + " / " + mode.lines.length, "ok");
    }
  }

  function enterJsonlMode(rawFull, opts) {
    const options = opts || {};
    if (!JSONL || typeof JSONL.parse !== "function") {
      setStatus("JSONL 模块未加载", "error");
      return false;
    }
    const doc = activeDoc();
    if (!doc) return false;
    const parsed = JSONL.parse(rawFull == null ? "" : String(rawFull));
    let recordIndex = typeof options.recordIndex === "number" ? options.recordIndex : 0;
    if (recordIndex < 0) recordIndex = 0;
    if (parsed.lines.length && recordIndex >= parsed.lines.length) {
      recordIndex = parsed.lines.length - 1;
    }
    doc.jsonlMode = {
      lines: parsed.lines.map(function (line) {
        return {
          index: line.index,
          rawText: line.rawText,
          byteOffset: line.byteOffset,
          isValid: line.isValid,
        };
      }),
      recordIndex: recordIndex,
      // 原始文本与换行风格，用于写回时保留 CRLF 与尾随换行。
      source: rawFull == null ? "" : String(rawFull),
      eol: /\r\n/.test(String(rawFull == null ? "" : rawFull)) ? "\r\n" : "\n",
    };
    Doc.setText(doc, jsonlFullText(doc), {});
    if (options.markSaved) Doc.markSaved(doc);
    // 新打开 JSONL：按「当前这一条」原文判断展开，不是整份文件。
    if (options.judgeExpansion) {
      const line = doc.jsonlMode.lines[recordIndex];
      pendingExpansionText = line ? line.rawText : "";
    }
    showJsonlRecord(recordIndex, { skipFlush: true, silent: options.silent });
    return true;
  }

  function exitJsonlMode(opts) {
    const options = opts || {};
    const doc = activeDoc();
    if (!doc || !doc.jsonlMode) return;
    flushJsonlRecordToBuffer();
    const full = jsonlFullText(doc);
    doc.jsonlMode = null;
    Doc.setText(doc, full, { markDirty: !options.markSaved });
    if (options.markSaved) Doc.markSaved(doc);
    els.editor.value = full;
    updateEditorLineNumbers();
    if (editorSearchValue()) applyEditorSearch(editorSearchValue(), { silent: true });
    else updateEditorHighlights();
    updateJsonlChrome();
    updateDirtyMark();
    refreshTree();
    schedulePersistSession();
    if (!options.silent) setStatus("已切换为整文件编辑", "ok");
  }

  function openSettingsPanel() {
    if (!els.settingsPanel) return;
    if (els.settingsDefaultIndent) {
      els.settingsDefaultIndent.value = prefs.defaultIndent;
    }
    if (els.settingsAutoFormat) {
      els.settingsAutoFormat.checked = !!prefs.autoFormat;
    }
    els.settingsPanel.hidden = false;
  }

  function closeSettingsPanel() {
    if (!els.settingsPanel) return;
    els.settingsPanel.hidden = true;
  }

  function discardAndCloseSettings() {
    closeSettingsPanel();
  }

  function saveAndCloseSettings() {
    const nextIndent = els.settingsDefaultIndent
      ? els.settingsDefaultIndent.value
      : prefs.defaultIndent;
    const nextAutoFormat = els.settingsAutoFormat
      ? !!els.settingsAutoFormat.checked
      : !!prefs.autoFormat;
    prefs = Pref.create({
      defaultIndent: nextIndent,
      autoFormat: nextAutoFormat,
    });
    savePreferences();
    closeSettingsPanel();
    setStatus("设置已保存", "ok");
  }

  function persistSession() {
    if (!services || typeof services.writeSession !== "function") return;
    try {
      flushEditorToActiveDoc();
      services.writeSession(JSON.stringify(WS.toSnapshot(ws)));
    } catch (err) {
      /* 无 utools / 写失败时不抛 */
    }
  }

  function schedulePersistSession() {
    if (!services || typeof services.writeSession !== "function") return;
    if (sessionWriteTimer) clearTimeout(sessionWriteTimer);
    sessionWriteTimer = setTimeout(() => {
      sessionWriteTimer = null;
      persistSession();
    }, 300);
  }

  function loadRecentFromDb() {
    if (!window.utools || !utools.dbStorage || typeof utools.dbStorage.getItem !== "function") {
      return;
    }
    try {
      const stored = utools.dbStorage.getItem(RECENT_KEY);
      if (!Array.isArray(stored)) return;
      ws.recentFiles = stored
        .filter(function (p) {
          return typeof p === "string" && p;
        })
        .slice(0, WS.MAX_RECENT);
    } catch (err) {
      /* 无 utools / 读失败时不抛 */
    }
  }

  function persistRecent() {
    if (!window.utools || !utools.dbStorage || typeof utools.dbStorage.setItem !== "function") {
      return;
    }
    try {
      utools.dbStorage.setItem(RECENT_KEY, ws.recentFiles.slice());
    } catch (err) {
      /* 无 utools / 写失败时不抛 */
    }
  }

  function rememberRecent(filePath) {
    if (!filePath) return;
    WS.addRecent(ws, filePath);
    persistRecent();
  }

  function removeRecent(filePath) {
    if (!filePath) return;
    const path = String(filePath);
    ws.recentFiles = ws.recentFiles.filter(function (p) {
      return p !== path;
    });
    persistRecent();
  }

  function hideRecentMenu() {
    if (els.recentMenu) els.recentMenu.hidden = true;
  }

  function showRecentMenu() {
    if (!els.recentMenu || !els.btnRecent) return;
    els.recentMenu.innerHTML = "";
    if (!ws.recentFiles.length) {
      const empty = document.createElement("li");
      empty.className = "is-empty";
      empty.textContent = "暂无最近文件";
      els.recentMenu.appendChild(empty);
    } else {
      ws.recentFiles.forEach(function (filePath) {
        const item = document.createElement("li");
        item.dataset.path = filePath;
        item.textContent = filePath;
        item.title = filePath;
        els.recentMenu.appendChild(item);
      });
    }
    els.recentMenu.hidden = false;
    const btnRect = els.btnRecent.getBoundingClientRect();
    const menuRect = els.recentMenu.getBoundingClientRect();
    const maxX = window.innerWidth - menuRect.width - 4;
    const maxY = window.innerHeight - menuRect.height - 4;
    els.recentMenu.style.left = `${Math.max(0, Math.min(btnRect.left, maxX))}px`;
    els.recentMenu.style.top = `${Math.max(0, Math.min(btnRect.bottom + 2, maxY))}px`;
  }

  function openRecentPath(filePath) {
    if (!filePath) return;
    if (!pluginServices() || typeof pluginServices().readGrantedText !== "function") {
      setStatus("当前环境不支持打开文件", "error");
      return;
    }
    try {
      const fileName = filePath.split(/[/\\]/).pop();
      flushEditorToActiveDoc();
      const result = openFileIntoWorkspace(filePath, fileName);
      if (!result.ok) {
        setStatus(result.error === "max tabs" ? "标签已达上限（20）" : "打开失败", "error");
        return;
      }
      bindActiveDocToEditor();
      syncDiffPanelAfterTabsChange();
      schedulePersistSession();
      setStatus(`已打开 ${fileName}`, "ok");
    } catch (err) {
      removeRecent(filePath);
      const unauthorized = err && err.message === "路径未授权";
      setStatus(
        unauthorized ? "该文件未授权，请用「打开」重新选择" : `打开失败: ${err.message || err}`,
        "error"
      );
    }
  }

  function restoreSession() {
    let raw = null;
    if (services && typeof services.readSession === "function") {
      try {
        raw = services.readSession();
      } catch (err) {
        raw = null;
      }
    }
    if (raw) {
      try {
        ws = WS.fromSnapshot(JSON.parse(raw));
      } catch (err) {
        WS.ensureTab(ws);
      }
    } else {
      WS.ensureTab(ws);
      if (
        pluginServices() &&
        typeof pluginServices().sessionProblem === "function" &&
        pluginServices().sessionProblem() === "too-large"
      ) {
        setStatus("上次会话过大，未恢复，原文件已保留", "error");
      }
    }
    loadRecentFromDb();
    loadPreferences();
    bindActiveDocToEditor();
    pluginReady = true;
    deferMcpDiff = true;
    try {
      if (pendingPluginEnter) {
        const action = pendingPluginEnter;
        pendingPluginEnter = null;
        handlePluginEnter(action);
      }
      if (pendingEnteredFiles) {
        const files = pendingEnteredFiles;
        pendingEnteredFiles = null;
        openEnteredFileList(files);
      }
    } finally {
      deferMcpDiff = false;
    }
    showPendingMcpDiff();
  }

  function onPluginEnter(action) {
    if (!pluginReady) {
      pendingPluginEnter = action;
      return;
    }
    handlePluginEnter(action);
  }

  function confirmDiscardDirtyDocs(docs, message) {
    const dirty = (docs || []).filter(function (doc) {
      return doc && doc.isDirty;
    });
    if (!dirty.length) return true;
    return window.confirm(message || "有未保存的更改，确定丢弃？");
  }

  function saveSearchToDoc(doc) {
    if (!doc) return;
    // 旧的常驻查找框已去掉，按当前查找条保存，切回标签时才能还原。
    doc.editorSearchQuery = String(editorSearchValue() || "");
    doc.treeSearchQuery = els.treeSearch ? String(els.treeSearch.value || "") : "";
  }

  function restoreSearchFromDoc(doc) {
    // 查找条关着时不还原查找词：关闭后的查找已经结束，切标签不应重新出现高亮。
    const editorQ =
      editorFindBarVisible() && doc && doc.editorSearchQuery != null ? String(doc.editorSearchQuery) : "";
    const treeQ = doc && doc.treeSearchQuery != null ? String(doc.treeSearchQuery) : "";
    setEditorSearchValue(editorQ);
    if (els.treeSearch) els.treeSearch.value = treeQ;
    state.editorSearchApplied = editorQ;
    state.treeSearchApplied = treeQ;
    state.editorMatches = [];
    state.editorMatchIndex = -1;
    state.matches = [];
    state.matchIndex = -1;
    if (editorQ) applyEditorSearch(editorQ, { silent: true });
    else {
      updateEditorSearchCount();
      updateEditorHighlights();
    }
    if (treeQ) applySearch(treeQ, { silent: true });
    else {
      updateSearchCount();
      if (state.root) renderTree();
    }
  }

  function bindActiveDocToEditor() {
    const doc = activeDoc();
    if (!doc) return;
    // 切换文档时不再把 indentKey 写回已删除的工具栏下拉。
    restoreExpandedFromDoc(doc);
    state.selectedId = null;
    state.matches = [];
    state.matchIndex = -1;
    state.editorMatches = [];
    state.editorMatchIndex = -1;
    updateDirtyMark();
    if (doc.jsonlMode) {
      showJsonlRecord(doc.jsonlMode.recordIndex || 0, { skipFlush: true, silent: true });
    } else {
      els.editor.value = doc.rawText == null ? "" : String(doc.rawText);
      updateEditorLineNumbers();
      updateJsonlChrome();
      refreshTree();
    }
    restoreSearchFromDoc(doc);
    renderTabs();
  }

  let renameCommitting = false;

  function renderTabs() {
    if (!els.tabList) return;
    state.suppressRenameBlur = true;
    els.tabList.innerHTML = "";
    ws.tabs.forEach((doc, index) => {
      const renaming = state.renamingIndex === index;
      const item = document.createElement(renaming ? "div" : "button");
      if (!renaming) item.type = "button";
      item.className =
        "tab-item" +
        (index === ws.activeIndex ? " is-active" : "") +
        (renaming ? " is-renaming" : "");
      item.setAttribute("role", "tab");
      item.setAttribute("aria-selected", index === ws.activeIndex ? "true" : "false");
      item.dataset.index = String(index);
      if (renaming) {
        item.appendChild(createRenameInput());
      } else {
        const label = tabDisplayName(doc, index);
        const labelEl = document.createElement("span");
        labelEl.className = "tab-label";
        labelEl.textContent = doc.isDirty ? "• " + label : label;
        labelEl.title = label;
        item.appendChild(labelEl);
        item.addEventListener("mousedown", (event) => {
          if (event.button !== 0) return;
          if (state.renamingIndex >= 0 && state.renamingIndex !== index) {
            state.pendingTabActivate = index;
          }
        });
        item.addEventListener("click", () => switchToTab(index));
        item.addEventListener("dblclick", (event) => {
          if (event.target.closest(".tab-close")) return;
          event.preventDefault();
          startRename(index);
        });
      }
      item.appendChild(createTabCloseButton(index));
      item.addEventListener("contextmenu", (event) => {
        event.preventDefault();
        showTabMenu(event.clientX, event.clientY, index);
      });
      els.tabList.appendChild(item);
    });
    state.suppressRenameBlur = false;
    focusRenameInput();
  }

  function createRenameInput() {
    const input = document.createElement("input");
    input.type = "text";
    input.className = "tab-rename-input";
    input.setAttribute("aria-label", "标签名称");
    input.value = state.renameDraft;
    input.addEventListener("input", () => {
      state.renameDraft = input.value;
      state.renameCursor = input.selectionStart;
    });
    input.addEventListener("keyup", () => {
      state.renameCursor = input.selectionStart;
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        commitRename();
      } else if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        cancelRename();
      }
    });
    input.addEventListener("blur", () => {
      if (state.suppressRenameBlur || state.renamingIndex < 0) return;
      if (state.renameCancelOnBlur) {
        state.renameCancelOnBlur = false;
        cancelRename();
        return;
      }
      commitRename();
    });
    return input;
  }

  function createTabCloseButton(index) {
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "tab-close";
    closeBtn.title = "关闭";
    closeBtn.setAttribute("aria-label", "关闭标签");
    closeBtn.textContent = "×";
    closeBtn.addEventListener("mousedown", (event) => {
      if (state.renamingIndex !== index) return;
      event.preventDefault();
      event.stopPropagation();
      state.renameCancelOnBlur = true;
      state.pendingCloseFromRename = true;
      cancelRename();
      closeTabAt(index);
      state.renameCancelOnBlur = false;
      setTimeout(() => {
        state.pendingCloseFromRename = false;
      }, 0);
    });
    closeBtn.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (state.pendingCloseFromRename) {
        state.pendingCloseFromRename = false;
        state.renameCancelOnBlur = false;
        return;
      }
      if (state.renamingIndex === index) cancelRename();
      closeTabAt(index);
    });
    return closeBtn;
  }

  function focusRenameInput() {
    if (state.renamingIndex < 0 || !els.tabList) return;
    const input = els.tabList.querySelector(".tab-rename-input");
    if (!input) return;
    state.suppressRenameBlur = true;
    input.focus();
    if (state.renameShouldFocus) {
      input.select();
      state.renameShouldFocus = false;
      state.renameCursor = null;
    } else if (state.renameCursor != null) {
      const pos = Math.max(0, Math.min(state.renameCursor, input.value.length));
      input.setSelectionRange(pos, pos);
    }
    state.suppressRenameBlur = false;
  }

  document.addEventListener("mousedown", (event) => {
    if (state.renamingIndex < 0 || state.suppressRenameBlur || renameCommitting) return;
    const target = event.target;
    if (target && target.closest) {
      const renamingItem = target.closest(".tab-item.is-renaming");
      if (renamingItem && !target.closest(".tab-close")) return;
    }
    commitRename();
  });

  function startRename(index) {
    if (index < 0 || index >= ws.tabs.length) return;
    if (state.renamingIndex === index) {
      state.renameShouldFocus = true;
      focusRenameInput();
      return;
    }
    if (state.renamingIndex >= 0) commitRename();
    const doc = ws.tabs[index];
    if (!doc) return;
    state.renamingIndex = index;
    state.renameDraft = tabDisplayName(doc, index);
    state.renameCursor = null;
    state.renameShouldFocus = true;
    state.pendingTabActivate = -1;
    renderTabs();
  }

  function commitRename() {
    if (state.renamingIndex < 0 || renameCommitting) return;
    renameCommitting = true;
    const index = state.renamingIndex;
    const raw = state.renameDraft;
    const activate = state.pendingTabActivate;
    state.renamingIndex = -1;
    state.renameDraft = "";
    state.renameCursor = null;
    state.renameShouldFocus = false;
    state.pendingTabActivate = -1;
    state.renameCancelOnBlur = false;
    if (index >= 0 && index < ws.tabs.length) WS.renameTab(ws, index, raw);
    renderTabs();
    syncDiffPanelAfterTabsChange();
    schedulePersistSession();
    renameCommitting = false;
    if (activate >= 0 && activate < ws.tabs.length && activate !== ws.activeIndex) {
      switchToTab(activate);
    }
  }

  function cancelRename() {
    if (state.renamingIndex < 0) return;
    state.renamingIndex = -1;
    state.renameDraft = "";
    state.renameCursor = null;
    state.renameShouldFocus = false;
    state.pendingTabActivate = -1;
    renderTabs();
  }

  function switchToTab(index) {
    if (index < 0 || index >= ws.tabs.length) return;
    if (index === ws.activeIndex) {
      renderTabs();
      return;
    }
    flushEditorToActiveDoc();
    saveSearchToDoc(activeDoc());
    WS.activate(ws, index);
    bindActiveDocToEditor();
    schedulePersistSession();
  }

  function createNewTab() {
    flushEditorToActiveDoc();
    saveSearchToDoc(activeDoc());
    const result = WS.newTab(ws);
    if (!result.ok) {
      setStatus("标签已达上限（20）", "error");
      return;
    }
    const doc = WS.activeDoc(ws);
    Pref.applyToNewDoc(doc, prefs);
    doc.editorSearchQuery = "";
    doc.treeSearchQuery = "";
    bindActiveDocToEditor();
    syncDiffPanelAfterTabsChange();
    schedulePersistSession();
    setStatus("已新建标签", "ok");
  }

  function closeTabAt(index) {
    if (index < 0 || index >= ws.tabs.length) return;
    flushEditorToActiveDoc();
    saveSearchToDoc(activeDoc());
    const doc = ws.tabs[index];
    if (!confirmDiscardDirtyDocs([doc], "该标签有未保存的更改，确定关闭？")) return;
    WS.closeTab(ws, index);
    bindActiveDocToEditor();
    syncDiffPanelAfterTabsChange();
    schedulePersistSession();
  }

  function duplicateTabAt(index) {
    if (index < 0 || index >= ws.tabs.length) return;
    flushEditorToActiveDoc();
    const result = WS.duplicateTab(ws, index);
    if (!result.ok) {
      setStatus(result.error === "max tabs" ? "标签已达上限（20）" : "创建副本失败", "error");
      return;
    }
    bindActiveDocToEditor();
    syncDiffPanelAfterTabsChange();
    schedulePersistSession();
    setStatus("已创建副本", "ok");
  }

  function closeOtherTabs(keepIndex) {
    if (keepIndex < 0 || keepIndex >= ws.tabs.length) return;
    flushEditorToActiveDoc();
    const others = ws.tabs.filter(function (_doc, i) {
      return i !== keepIndex;
    });
    if (!confirmDiscardDirtyDocs(others, "其他标签中有未保存的更改，确定全部关闭？")) return;
    WS.closeOthers(ws, keepIndex);
    bindActiveDocToEditor();
    syncDiffPanelAfterTabsChange();
    schedulePersistSession();
    setStatus("已关闭其他标签", "ok");
  }

  function hideTabMenu() {
    if (els.tabMenu) els.tabMenu.hidden = true;
    state.tabMenuIndex = -1;
  }

  function showTabMenu(x, y, index) {
    if (!els.tabMenu) return;
    state.tabMenuIndex = index;
    els.tabMenu.hidden = false;
    const rect = els.tabMenu.getBoundingClientRect();
    const maxX = window.innerWidth - rect.width - 4;
    const maxY = window.innerHeight - rect.height - 4;
    els.tabMenu.style.left = `${Math.max(0, Math.min(x, maxX))}px`;
    els.tabMenu.style.top = `${Math.max(0, Math.min(y, maxY))}px`;
  }

  function setStatus(message, kind) {
    els.status.textContent = message;
    els.status.classList.remove("is-error", "is-ok");
    if (kind === "error") els.status.classList.add("is-error");
    if (kind === "ok") els.status.classList.add("is-ok");
  }

  function joinStatusHint(message, hint) {
    const base = message == null ? "" : String(message).trim();
    const tip = hint == null ? "" : String(hint).trim();
    if (!base) return tip;
    if (!tip) return base;
    if (/[.。!！?？]$/.test(base)) return base + " " + tip;
    return base + "。" + tip;
  }

  function updateDirtyMark() {
    // 文本栏标题右侧的未保存红点已去掉。未保存标记只画在标签上。
    renderTabs();
  }

  function markProgrammaticDirty() {
    const doc = activeDoc();
    if (!doc) return;
    Doc.markDirty(doc);
    updateDirtyMark();
  }

  function copyText(text) {
    if (window.utools && typeof utools.copyText === "function") {
      utools.copyText(String(text ?? ""));
      return;
    }
    if (services && typeof services.writeClipboard === "function") {
      services.writeClipboard(text);
      return;
    }
    navigator.clipboard.writeText(String(text ?? ""));
  }

  function readClipboard() {
    if (services && typeof services.readClipboard === "function") {
      return services.readClipboard();
    }
    return "";
  }

  function setEditorText(text, opts) {
    const options = opts || {};
    const value = text == null ? "" : String(text);
    const doc = activeDoc();
    els.editor.value = value;
    if (doc && doc.jsonlMode && options.clearFile) {
      clearJsonlMode(doc);
      Doc.setText(doc, value, { markDirty: false });
    } else if (doc && doc.jsonlMode) {
      const mode = doc.jsonlMode;
      const index = mode.recordIndex;
      if (index >= 0 && index < mode.lines.length) {
        let stored = value;
        try {
          stored = core.minify(value);
          mode.lines[index].isValid = true;
        } catch (_err) {
          mode.lines[index].isValid = false;
        }
        mode.lines[index].rawText = stored;
      }
      Doc.setText(doc, jsonlFullText(doc), { markDirty: false });
    } else if (doc) {
      Doc.setText(doc, value, { markDirty: false });
    }
    if (options.filePath && doc) {
      Doc.setFile(doc, {
        filePath: options.filePath,
        fileName: options.fileName || options.filePath.split(/[/\\]/).pop(),
      });
    } else if (options.clearFile && doc) {
      Doc.clearFile(doc);
    }
    if ((options.filePath || options.clearFile) && doc) {
      Doc.markSaved(doc);
    }
    updateJsonlChrome();
    updateDirtyMark();
    updateEditorLineNumbers();
    if (editorSearchValue()) applyEditorSearch(editorSearchValue(), { silent: true });
    else updateEditorHighlights();
    scheduleParse(options.immediate);
  }

  function scheduleParse(immediate) {
    clearTimeout(state.parseTimer);
    if (immediate) {
      refreshTree();
      return;
    }
    state.parseTimer = setTimeout(refreshTree, 180);
  }


  function persistExpandedToDoc() {
    const doc = activeDoc();
    if (!doc) return;
    doc.expandedIds = Array.from(state.expanded || []);
  }

  function restoreExpandedFromDoc(doc) {
    if (doc && Array.isArray(doc.expandedIds) && doc.expandedIds.length) {
      state.expanded = new Set(doc.expandedIds);
    } else {
      state.expanded = new Set(["0"]);
    }
    if (!state.expanded.has("0")) state.expanded.add("0");
  }

  function applyDefaultExpansionForText(originalText) {
    const Size = globalThis.DotJSONSize;
    const bytes = Size ? Size.utf8ByteLength(originalText || "") : String(originalText || "").length;
    if (Size && Size.isLargeJSON(bytes)) {
      state.expanded = new Set(["0"]);
    } else if (state.root) {
      const ids = (globalThis.DotJSONTreeEdit && DotJSONTreeEdit.descendantIds)
        ? DotJSONTreeEdit.descendantIds(state.root, "0")
        : ["0"];
      state.expanded = new Set(ids);
    } else {
      state.expanded = new Set(["0"]);
    }
    persistExpandedToDoc();
  }

  function refreshTree() {
    const text = els.editor.value;
    if (!text.trim()) {
      state.root = null;
      state.matches = [];
      state.matchIndex = -1;
      els.tree.innerHTML = '<div class="tree-empty">输入 JSON 后在此显示树结构</div>';
      setStatus("空文档");
      updateSearchCount();
      return;
    }

    const built = core.buildRootTree(text);
    if (!built.ok) {
      state.root = null;
      state.matches = [];
      state.matchIndex = -1;
      const line = core.parseErrorLine(text);
      const lineHint = line != null ? `line ${line}` : null;
      const base = lineHint ? `${built.error} (${lineHint})` : built.error;
      const guide = looksLikeJsonl(text)
        ? "请点击上方「逐条浏览」按行查看"
        : "可点击「格式化」尝试修复";
      const detail = lineHint
        ? `${built.error}\n${lineHint}\n${guide}`
        : `${built.error}\n${guide}`;
      els.tree.innerHTML = `<div class="tree-error">解析失败\n${escapeHtml(detail)}</div>`;
      setStatus(base, "error");
      updateJsonlChrome();
      updateSearchCount();
      return;
    }

        state.root = built.root;
    if (pendingExpansionText != null) {
      applyDefaultExpansionForText(pendingExpansionText);
      pendingExpansionText = null;
    } else {
      persistExpandedToDoc();
    } if (!state.expanded.has("0")) state.expanded.add("0");
    renderTree();
    applySearch(els.treeSearch.value, { silent: true });
    updateJsonlChrome();
    setStatus("有效 JSON", "ok");
  }

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function renderTree() {
    if (!state.root) return;
    const frag = document.createDocumentFragment();
    const activeId =
      state.matchIndex >= 0 && state.matches[state.matchIndex]
        ? state.matches[state.matchIndex].id
        : null;
    const matchIds = new Set(state.matches.map((m) => m.id));

    function walk(node, depth) {
      const row = document.createElement("div");
      row.className = "tree-node";
      row.dataset.id = node.id;
      row.style.paddingLeft = `${8 + depth * 14}px`;

      if (state.selectedId === node.id) row.classList.add("is-selected");
      if (matchIds.has(node.id)) row.classList.add("is-match");
      if (activeId === node.id) row.classList.add("is-active-match");

      const hasChildren = node.children && node.children.length > 0;
      const expanded = state.expanded.has(node.id);
      const twistie = document.createElement("span");
      twistie.className = "tree-twistie" + (hasChildren ? "" : " is-leaf");
      twistie.textContent = hasChildren ? (expanded ? "▾" : "▸") : "·";
      row.appendChild(twistie);

      if (node.key !== "" && node.jsonPath !== "$") {
        const keyEl = document.createElement("span");
        keyEl.className = "tree-key";
        keyEl.textContent = node.key;
        row.appendChild(keyEl);
        const colon = document.createElement("span");
        colon.className = "tree-colon";
        colon.textContent = ":";
        row.appendChild(colon);
      }

      const valueEl = document.createElement("span");
      valueEl.className = `tree-value type-${node.type}`;
      valueEl.textContent = node.summary;
      row.appendChild(valueEl);

      frag.appendChild(row);

      if (hasChildren && expanded) {
        node.children.forEach((child) => walk(child, depth + 1));
      }
    }

    walk(state.root, 0);
    els.tree.innerHTML = "";
    els.tree.appendChild(frag);

    if (activeId) {
      const activeRow = els.tree.querySelector(`[data-id="${CSS.escape(activeId)}"]`);
      if (activeRow) activeRow.scrollIntoView({ block: "nearest" });
    }
  }

  function toggleExpand(id) {
    if (state.expanded.has(id)) state.expanded.delete(id);
    else state.expanded.add(id);
    persistExpandedToDoc();
    renderTree();
  }

  function applySearch(query, opts) {
    const options = opts || {};
    state.matches = [];
    state.matchIndex = -1;
    if (!state.root || !query || !query.trim()) {
      updateSearchCount();
      renderTree();
      return;
    }

    core.collectSearchMatches(state.root, query.trim(), state.matches);
    if (state.matches.length && !options.silent) {
      state.matchIndex = 0;
      expandToMatch(state.matches[0].id);
    }
    updateSearchCount();
    renderTree();
  }

  function expandToMatch(id) {
    const ancestors = core.ancestorIds(state.root, id);
    ancestors.forEach((aid) => state.expanded.add(aid));
    state.expanded.add(id);
  }

  function updateSearchCount() {
    if (!els.treeSearch.value.trim() || !state.matches.length) {
      els.searchCount.textContent = state.matches.length ? "0/0" : "";
      return;
    }
    els.searchCount.textContent = `${state.matchIndex + 1}/${state.matches.length}`;
  }

  function gotoMatch(delta) {
    if (!state.matches.length) return;
    state.matchIndex = (state.matchIndex + delta + state.matches.length) % state.matches.length;
    expandToMatch(state.matches[state.matchIndex].id);
    updateSearchCount();
    renderTree();
  }

  function findToggleOn(id) {
    const el = document.getElementById(id);
    return !!(el && el.classList.contains("is-on"));
  }

  function collectEditorOffsets(text, query) {
    // returns [{start,end}, ...]
    const offsets = [];
    if (!query) return offsets;
    const matchCase = findToggleOn("find-case");
    const wholeWord = findToggleOn("find-word");
    const useRegex = findToggleOn("find-regex");
    const inSelection = findToggleOn("find-selection");
    let scopes = [{ start: 0, end: text.length }];
    if (inSelection) {
      let scope = state.editorFindSelectionScope;
      if (!scope || scope.end <= scope.start) {
        const a = els.editor.selectionStart;
        const b = els.editor.selectionEnd;
        if (b > a) scope = { start: a, end: b };
      }
      if (scope && scope.end > scope.start) {
        scopes = [{ start: scope.start, end: scope.end }];
      } else {
        state.editorFindSelectionScope = null;
        const btn = document.getElementById("find-selection");
        if (btn) btn.classList.remove("is-on");
      }
    }
    function isWordChar(ch) {
      return /[A-Za-z0-9_]/.test(ch);
    }
    function pushMatch(start, end) {
      if (end <= start) return;
      if (wholeWord && !useRegex) {
        const before = start === 0 ? "" : text[start - 1];
        const after = end >= text.length ? "" : text[end];
        if ((before && isWordChar(before)) || (after && isWordChar(after))) return;
      }
      offsets.push({ start: start, end: end });
    }
    scopes.forEach(function (scope) {
      const slice = text.slice(scope.start, scope.end);
      if (useRegex) {
        let pattern = query;
        if (wholeWord) pattern = "\\b(?:" + query + ")\\b";
        let re;
        try {
          re = new RegExp(pattern, matchCase ? "g" : "gi");
        } catch (_e) {
          return;
        }
        let m;
        while ((m = re.exec(slice))) {
          if (!m[0].length) { re.lastIndex += 1; continue; }
          pushMatch(scope.start + m.index, scope.start + m.index + m[0].length);
          const stored = offsets[offsets.length - 1];
          if (stored && stored.start === scope.start + m.index) {
            stored.groups = Array.prototype.map.call(m, function (group) {
              return group == null ? "" : String(group);
            });
          }
          if (m.index === re.lastIndex) re.lastIndex += 1;
        }
        return;
      }
      if (!matchCase) {
        // 大小写不敏感时用正则而不是 toLowerCase + indexOf：某些字符小写化后长度
        // 会变（如 İ → 2 个码元），用折叠后的下标去切原文会整体错位。
        const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const re = new RegExp(escaped, "gi");
        let m;
        while ((m = re.exec(slice))) {
          if (!m[0].length) { re.lastIndex += 1; continue; }
          pushMatch(scope.start + m.index, scope.start + m.index + m[0].length);
          if (m.index === re.lastIndex) re.lastIndex += 1;
        }
        return;
      }
      let from = 0;
      while (from <= slice.length) {
        const idx = slice.indexOf(query, from);
        if (idx === -1) break;
        pushMatch(scope.start + idx, scope.start + idx + query.length);
        from = idx + Math.max(query.length, 1);
      }
    });
    return offsets;
  }

  function updateEditorSearchCount() {
    const el = editorSearchCountEl();
    if (!el) return;
    const query = editorSearchValue();
    if (!query) { el.textContent = ""; el.classList.remove("is-empty"); return; }
    if (!state.editorMatches.length) { el.textContent = "No results"; el.classList.add("is-empty"); return; }
    el.textContent = (state.editorMatchIndex + 1) + " of " + state.editorMatches.length;
    el.classList.remove("is-empty");
  }

  function scrollEditorToOffset(offset) {
    const text = els.editor.value;
    const before = text.slice(0, offset);
    const lineIndex = before.split("\n").length - 1;
    const style = window.getComputedStyle(els.editor);
    const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.4 || 18;
    const paddingTop = parseFloat(style.paddingTop) || 0;
    const viewLines = Math.max(1, Math.floor(els.editor.clientHeight / lineHeight));
    const targetTop = paddingTop + lineIndex * lineHeight - lineHeight * Math.floor(viewLines / 3);
    els.editor.scrollTop = Math.max(0, targetTop);
  }

  /** 选中 textarea 中 1-based 行（尽力滚动到可视区）。 */
  function selectEditorLine(line) {
    if (line == null || line < 1) return;
    const text = els.editor.value;
    const lines = text.split("\n");
    const index = Math.min(line - 1, lines.length - 1);
    let start = 0;
    for (let i = 0; i < index; i += 1) {
      start += lines[i].length + 1;
    }
    const end = start + (lines[index] ? lines[index].length : 0);
    try {
      els.editor.focus();
      els.editor.setSelectionRange(start, end);
      scrollEditorToOffset(start);
    } catch (_err) {
      /* ignore selection failures in headless contexts */
    }
  }

  function updateEditorLineNumbers() {
    if (!els.editorGutter || !els.editor) return;
    const text = els.editor.value == null ? "" : String(els.editor.value);
    const count = text.length ? text.split("\n").length : 1;
    const digits = String(count).length;
    const lines = [];
    for (let i = 1; i <= count; i += 1) lines.push(String(i));
    els.editorGutter.textContent = lines.join("\n");
    els.editorGutter.style.minWidth = Math.max(36, 12 + digits * 8) + "px";
    syncEditorGutterScroll();
  }

  function syncEditorGutterScroll() {
    if (!els.editorGutter || !els.editor) return;
    els.editorGutter.scrollTop = els.editor.scrollTop;
  }

  function syncEditorHighlightScroll() {
    if (els.editorHighlight) {
      els.editorHighlight.scrollTop = els.editor.scrollTop;
      els.editorHighlight.scrollLeft = els.editor.scrollLeft;
    }
    syncEditorGutterScroll();
  }

  function updateEditorHighlights() {
    if (!els.editorHighlight) return;
    const text = els.editor.value == null ? "" : String(els.editor.value);
    const query = editorSearchValue() == null ? "" : String(editorSearchValue());
    if (!query || !state.editorMatches.length) {
      els.editorHighlight.textContent = text;
      syncEditorHighlightScroll();
      return;
    }
    const frag = document.createDocumentFragment();
    let cursor = 0;
    state.editorMatches.forEach(function (match, i) {
      const start = typeof match === "number" ? match : match.start;
      const end = typeof match === "number" ? match + query.length : match.end;
      if (start < cursor) return;
      if (start > cursor) {
        frag.appendChild(document.createTextNode(text.slice(cursor, start)));
      }
      const mark = document.createElement("mark");
      if (i === state.editorMatchIndex) mark.className = "is-active";
      mark.textContent = text.slice(start, end);
      frag.appendChild(mark);
      cursor = end;
    });
    if (cursor < text.length) {
      frag.appendChild(document.createTextNode(text.slice(cursor)));
    }
    els.editorHighlight.innerHTML = "";
    els.editorHighlight.appendChild(frag);
    syncEditorHighlightScroll();
  }

  function selectEditorMatch(index, opts) {
    const options = opts || {};
    const query = editorSearchValue();
    const match = state.editorMatches[index];
    if (match == null || !query) return;
    const start = typeof match === "number" ? match : match.start;
    const end = typeof match === "number" ? match + query.length : match.end;
    if (!options.keepSearchFocus) {
      els.editor.focus();
      try {
        els.editor.setSelectionRange(start, end);
      } catch (_err) {
        /* ignore */
      }
    }
    scrollEditorToOffset(start);
    updateEditorHighlights();
  }

  function applyEditorSearch(query, opts) {
    const options = opts || {};
    const q = query == null ? "" : String(query);
    state.editorMatches = [];
    state.editorMatchIndex = -1;
    if (!q) {
      updateEditorSearchCount();
      updateEditorHighlights();
      return;
    }
    state.editorMatches = collectEditorOffsets(els.editor.value, q);
    if (state.editorMatches.length) {
      state.editorMatchIndex = 0;
      if (!options.silent) selectEditorMatch(0, options);
      else updateEditorHighlights();
    } else {
      updateEditorHighlights();
    }
    updateEditorSearchCount();
  }

  function gotoEditorMatch(delta, opts) {
    const options = opts || {};
    const query = editorSearchValue();
    if (!query) return;
    state.editorMatches = collectEditorOffsets(els.editor.value, query);
    if (!state.editorMatches.length) {
      state.editorMatchIndex = -1;
      updateEditorSearchCount();
      updateEditorHighlights();
      return;
    }
    if (state.editorMatchIndex < 0) {
      state.editorMatchIndex = delta < 0 ? state.editorMatches.length - 1 : 0;
    } else {
      state.editorMatchIndex =
        (state.editorMatchIndex + delta + state.editorMatches.length) % state.editorMatches.length;
    }
    selectEditorMatch(state.editorMatchIndex, options);
    updateEditorSearchCount();
  }

  function looksLikeJsonl(text) {
    if (!JSONL || typeof JSONL.parse !== "function") return false;
    const raw = String(text == null ? "" : text);
    if (!raw.trim()) return false;
    try {
      JSON.parse(raw);
      return false;
    } catch (_err) {
      /* not a single JSON document */
    }
    const parsed = JSONL.parse(raw);
    let valid = 0;
    for (let i = 0; i < parsed.lines.length; i += 1) {
      if (parsed.lines[i].isValid) valid += 1;
      if (valid >= 2) return true;
    }
    return false;
  }

  function formatEditor() {
    const doc = activeDoc();
    const raw = els.editor.value;
    if (doc && !doc.jsonlMode && looksLikeJsonl(raw)) {
      if (enterJsonlMode(raw, { silent: false })) {
        markProgrammaticDirty();
        schedulePersistSession();
        setStatus("检测到 JSONL，已进入逐条浏览（可对当前条格式化）", "ok");
        return;
      }
    }
    try {
      const indent = indentKeyOf(doc);
      let text = raw;
      let repaired = false;
      try {
        text = core.format(text, indent);
      } catch (err) {
        text = core.format(core.repair(text), indent);
        repaired = true;
      }
      setEditorText(text, { immediate: true });
      markProgrammaticDirty();
      setStatus(repaired ? "已修复并格式化" : "已格式化", "ok");
    } catch (err) {
      const message = err && err.message ? err.message : String(err);
      const line = core.parseErrorLine(raw);
      if (looksLikeJsonl(raw)) {
        setStatus(joinStatusHint(message, "请点击「逐条浏览」按行查看"), "error");
        updateJsonlChrome();
      } else {
        const status =
          line != null ? joinStatusHint(message, "line " + line) : message;
        setStatus(status, "error");
      }
      if (line != null) selectEditorLine(line);
    }
  }

  function enterJsonlFromFullEditor() {
    flushEditorToActiveDoc();
    const doc = activeDoc();
    if (!doc) return;
    if (doc.jsonlMode) {
      setStatus("已在逐条浏览模式", "ok");
      updateJsonlChrome();
      return;
    }
    const raw = doc.rawText == null ? els.editor.value : String(doc.rawText);
    if (!String(raw).trim()) {
      setStatus("没有可浏览的内容", "error");
      return;
    }
    if (!looksLikeJsonl(raw) && !isJsonlFileName(doc.fileName) && !isJsonlFileName(doc.filePath)) {
      setStatus("当前内容不像 JSONL（需至少两行合法 JSON）", "error");
      return;
    }
    if (enterJsonlMode(raw, { silent: false })) {
      schedulePersistSession();
    }
  }

  function minifyEditor() {
    try {
      let text = els.editor.value;
      try {
        text = core.minify(text);
      } catch (err) {
        text = core.minify(core.repair(text));
      }
      setEditorText(text, { immediate: true });
      markProgrammaticDirty();
      setStatus("已压缩", "ok");
    } catch (err) {
      setStatus(err.message || String(err), "error");
    }
  }

  function toPythonEditor() {
    try {
      const doc = activeDoc();
      const text = py.toPython(els.editor.value, indentKeyOf(doc));
      setEditorText(text, { immediate: true });
      markProgrammaticDirty();
      setStatus("已转为 Python", "ok");
    } catch (err) {
      setStatus(err.message || String(err), "error");
    }
  }

  function toJSONEditor() {
    try {
      const doc = activeDoc();
      const text = py.toJSON(els.editor.value, indentKeyOf(doc));
      setEditorText(text, { immediate: true });
      markProgrammaticDirty();
      setStatus("已转为 JSON", "ok");
    } catch (err) {
      setStatus(err.message || String(err), "error");
    }
  }

  function openConvertResultTab(formatLabel, text) {
    const srcIndex = ws.activeIndex;
    const src = activeDoc();
    if (!src) return false;
    flushEditorToActiveDoc();
    // 转换结果标签记下的缩进也跟设置走，不复制源文档自己的 indentKey。
    const created = WS.openConvertedTab(ws, srcIndex, formatLabel, text, { indentKey: indentKeyOf(src) });
    if (!created.ok) {
      setStatus(created.error === "max tabs" ? "标签已达上限（20）" : "无法新建标签", "error");
      return false;
    }
    bindActiveDocToEditor();
    restoreSearchFromDoc(activeDoc());
    renderTabs();
    scheduleParse(true);
    return true;
  }

  function convertEditor(kind) {
    const FC = globalThis.DotJSONFormatConvert;
    if (!FC) {
      setStatus("转换模块未加载", "error");
      return;
    }
    const doc = activeDoc();
    const indentKey = indentKeyOf(doc);
    const original = els.editor.value;
    const labels = { xml: "XML", yaml: "YAML", toml: "TOML" };
    try {
      let text;
      if (kind === "xml") text = FC.toXML(original, indentKey);
      else if (kind === "yaml") text = FC.toYAML(original, indentKey);
      else if (kind === "toml") text = FC.toTOML(original);
      else throw new Error("未知转换类型");
      const label = labels[kind];
      if (!label) throw new Error("未知转换类型");
      if (!openConvertResultTab(label, text)) return;
      setStatus("已转换", "ok");
    } catch (err) {
      setStatus((err && err.message) || "转换失败", "error");
    }
  }


  function maybeFormatText(raw, indentKey) {
    if (!prefs.autoFormat) return { text: raw, formatted: false, repaired: false };
    try {
      return { text: core.format(raw, indentKey), formatted: true, repaired: false };
    } catch (err) {
      try {
        return {
          text: core.format(core.repair(raw), indentKey),
          formatted: true,
          repaired: true,
        };
      } catch (err2) {
        return { text: raw, formatted: false, repaired: false };
      }
    }
  }

  function applyPastedContent(clip, opts) {
    const options = opts || {};
    const pasted = clip == null ? "" : String(clip);
    if (!pasted) {
      setStatus("剪贴板为空", "error");
      return false;
    }
    const doc = activeDoc();
    const replaceAll = !!options.replaceAll;
    const start = replaceAll ? 0 : els.editor.selectionStart;
    const end = replaceAll ? els.editor.value.length : els.editor.selectionEnd;
    const before = replaceAll ? "" : els.editor.value.slice(0, start);
    const after = replaceAll ? "" : els.editor.value.slice(end);
    const merged = before + pasted + after;
    const canEnterJsonl =
      looksLikeJsonl(pasted) && !before.trim() && !after.trim();

    const PasteExp = globalThis.DotJSONPasteExpansion;
    const isFullDocument =
      replaceAll ||
      (PasteExp &&
        typeof PasteExp.isFullDocumentPaste === "function" &&
        PasteExp.isFullDocumentPaste(els.editor.value, start, end));

    if (canEnterJsonl) {
      if (doc && doc.jsonlMode) clearJsonlMode(doc);
      enterJsonlMode(pasted, { silent: false, judgeExpansion: true });
      markProgrammaticDirty();
      schedulePersistSession();
      setStatus("已粘贴并按 JSONL 浏览", "ok");
      return true;
    }

    if (doc && doc.jsonlMode) {
      // 当前条整份替换时，按粘贴原文（格式化前）重新决定展开。
      if (isFullDocument) pendingExpansionText = pasted;
      const recordText = merged;
      els.editor.value = recordText;
      updateEditorLineNumbers();
      try {
        els.editor.setSelectionRange(start + pasted.length, start + pasted.length);
      } catch (_err) {
        /* ignore */
      }
      syncJsonlDraftToDoc();
      if (prefs.autoFormat) {
        try {
          const pretty = core.format(els.editor.value, indentKeyOf(doc));
          els.editor.value = pretty;
          updateEditorLineNumbers();
          syncJsonlDraftToDoc();
          flushJsonlRecordToBuffer();
          showJsonlRecord(doc.jsonlMode.recordIndex, { skipFlush: true, silent: true });
          setStatus("已粘贴并格式化当前记录", "ok");
        } catch (_err) {
          updateDirtyMark();
          refreshTree();
          schedulePersistSession();
          setStatus("已粘贴到当前记录", "ok");
        }
      } else {
        updateDirtyMark();
        refreshTree();
        schedulePersistSession();
        setStatus("已粘贴到当前记录", "ok");
      }
      return true;
    }

    // 整份替换（工具栏或选区覆盖全文/空文档）：按格式化前原文判断展开。
    if (isFullDocument) pendingExpansionText = pasted;
    const result = maybeFormatText(merged, indentKeyOf(doc));
    setEditorText(result.text, { immediate: true });
    markProgrammaticDirty();
    if (result.formatted) {
      setStatus(result.repaired ? "已粘贴并修复格式化" : "已粘贴并格式化", "ok");
    } else if (prefs.autoFormat) {
      setStatus("已粘贴（未格式化）。可点击「格式化」尝试修复", "error");
    } else {
      setStatus("已粘贴", "ok");
    }
    return true;
  }

  async function pasteAndFormat() {
    const clip = readClipboard();
    applyPastedContent(clip, { replaceAll: true });
  }

  function hideMenu() {
    els.menu.hidden = true;
  }

  function showMenu(x, y, nodeId) {
    state.contextNodeId = nodeId;
    els.menu.hidden = false;
    const rect = els.menu.getBoundingClientRect();
    const maxX = window.innerWidth - rect.width - 4;
    const maxY = window.innerHeight - rect.height - 4;
    els.menu.style.left = `${Math.max(0, Math.min(x, maxX))}px`;
    els.menu.style.top = `${Math.max(0, Math.min(y, maxY))}px`;
  }

  function nodeById(id) {
    return state.root ? core.findNodeById(state.root, id) : null;
  }

  // —— events ——
  els.editor.addEventListener("input", () => {
    const doc = activeDoc();
    if (doc && doc.jsonlMode) syncJsonlDraftToDoc();
    else if (doc) Doc.setText(doc, els.editor.value, { markDirty: true });
    updateDirtyMark();
    updateEditorLineNumbers();
    scheduleParse(false);
    schedulePersistSession();
    if (editorSearchValue()) applyEditorSearch(editorSearchValue(), { silent: true });
    else updateEditorHighlights();
  });

  els.editor.addEventListener("scroll", syncEditorHighlightScroll);

  els.editor.addEventListener("paste", (event) => {
    const clip =
      (event.clipboardData && event.clipboardData.getData("text")) ||
      (event.clipboardData && event.clipboardData.getData("text/plain")) ||
      "";
    if (!clip) return;
    event.preventDefault();
    applyPastedContent(clip, { replaceAll: false });
  });

  els.editor.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
      event.preventDefault();
      showEditorFindBar();
      const fi = document.getElementById("find-input");
      if (fi) { fi.focus(); fi.select(); }
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      saveDocument();
    }
  });

  (function bindEditorFindBar() {
    const findBar = document.getElementById("editor-find-bar");
    if (findBar) {
      findBar.addEventListener("keydown", function (event) {
        if (event.key === "Escape") {
          hideEditorFindBar();
          event.preventDefault();
          event.stopPropagation();
        }
      });
    }
    const findInput = document.getElementById("find-input");
    if (findInput) {
      findInput.addEventListener("input", function () {
        clearTimeout(state.editorSearchTimer);
        state.editorSearchTimer = setTimeout(function () {
          applyEditorSearch(editorSearchValue(), { silent: true });
          state.editorSearchApplied = editorSearchValue();
        }, 120);
      });
      findInput.addEventListener("keydown", function (event) {
        if (event.key === "Escape") { hideEditorFindBar(); event.preventDefault(); return; }
        if (event.key === "ArrowUp") {
          stepEditorFindHistory(-1);
          event.preventDefault();
          return;
        }
        if (event.key === "ArrowDown") {
          stepEditorFindHistory(1);
          event.preventDefault();
          return;
        }
        if (event.key === "Enter") {
          const q = editorSearchValue();
          pushEditorFindHistory(q);
          if (!q) {
            event.preventDefault();
            return;
          }
          const focusOpts = { keepSearchFocus: true };
          if (!state.editorMatches.length || state.editorSearchApplied !== q) {
            applyEditorSearch(q, { silent: true });
            state.editorSearchApplied = q;
            if (state.editorMatches.length) {
              state.editorMatchIndex = event.shiftKey ? state.editorMatches.length - 1 : 0;
              selectEditorMatch(state.editorMatchIndex, focusOpts);
              updateEditorSearchCount();
            }
          } else {
            gotoEditorMatch(event.shiftKey ? -1 : 1, focusOpts);
          }
          event.preventDefault();
        }
      });
    }
    function on(id, fn) { const el = document.getElementById(id); if (el) el.addEventListener("click", fn); }
    on("find-close", hideEditorFindBar);
    on("find-prev", function () { gotoEditorMatch(-1, { keepSearchFocus: true }); });
    on("find-next", function () { gotoEditorMatch(1, { keepSearchFocus: true }); });
    on("find-toggle-replace", function () {
      const bar = document.getElementById("editor-find-bar");
      if (!bar) return;
      bar.classList.toggle("is-replace-open");
      syncFindBarReplaceChrome();
    });
    function toggle(id) { const el = document.getElementById(id); if (el) el.classList.toggle("is-on"); applyEditorSearch(editorSearchValue(), { silent: true }); }
    on("find-case", function () { toggle("find-case"); });
    on("find-word", function () { toggle("find-word"); });
    on("find-regex", function () { toggle("find-regex"); });
    on("find-selection", function () {
      const el = document.getElementById("find-selection");
      if (!el) return;
      const turningOn = !el.classList.contains("is-on");
      el.classList.toggle("is-on");
      if (turningOn) {
        const a = els.editor.selectionStart;
        const b = els.editor.selectionEnd;
        state.editorFindSelectionScope = b > a ? { start: a, end: b } : null;
      } else {
        state.editorFindSelectionScope = null;
      }
      applyEditorSearch(editorSearchValue(), { silent: true });
    });
    on("find-preserve", function () { const el = document.getElementById("find-preserve"); if (el) el.classList.toggle("is-on"); });
    on("find-replace-one", function () { replaceEditorMatch(false); });
    on("find-replace-all", function () { replaceEditorMatch(true); });
  })();

  function adjustEditorFindScopeForReplace(editStart, editEnd, replacementLength) {
    const FindScope = window.DotJSONEditorFindScope;
    if (!findToggleOn("find-selection") || !state.editorFindSelectionScope || !FindScope) return;
    state.editorFindSelectionScope = FindScope.adjustScopeForReplacement(
      state.editorFindSelectionScope,
      editStart,
      editEnd,
      replacementLength
    );
  }


  function parseReplaceString(replaceString) {
    const chars = Array.from(replaceString);
    const tokens = [];
    let buffer = "";
    function flush() {
      if (buffer) {
        tokens.push({ type: "text", value: buffer });
        buffer = "";
      }
    }
    let i = 0;
    while (i < chars.length) {
      const ch = chars[i];
      if (ch !== "$") {
        buffer += ch;
        i += 1;
        continue;
      }
      const next = i + 1 < chars.length ? chars[i + 1] : null;
      if (next === "$") {
        buffer += "$";
        i += 2;
        continue;
      }
      if (next === "&" || next === "0") {
        flush();
        tokens.push({ type: "group", index: 0 });
        i += 2;
        continue;
      }
      if (next && next >= "1" && next <= "9") {
        let index = Number(next);
        i += 2;
        if (i < chars.length && chars[i] >= "0" && chars[i] <= "9") {
          index = index * 10 + Number(chars[i]);
          i += 1;
        }
        flush();
        tokens.push({ type: "group", index: index });
        continue;
      }
      buffer += "$";
      i += 1;
    }
    flush();
    return tokens;
  }

  function substituteGroup(groups, index) {
    if (!groups) return "";
    if (index === 0) return groups[0] || "";
    let remainder = "";
    let n = index;
    while (n > 0) {
      if (n < groups.length) return groups[n] + remainder;
      remainder = String(n % 10) + remainder;
      n = Math.floor(n / 10);
    }
    return "$" + remainder;
  }

  function regexReplacement(template, match, original, useRegex, preserve, preserveCase) {
    if (!useRegex) return preserve ? preserveCase(template, original) : template;
    const tokens = parseReplaceString(template);
    const groups = match && match.groups && match.groups.length ? match.groups : [original];
    const isStatic = tokens.every(function (token) { return token.type === "text"; });
    if (isStatic) {
      const staticValue = tokens.map(function (token) { return token.value; }).join("");
      return preserve ? preserveCase(staticValue, original) : staticValue;
    }
    return tokens.map(function (token) {
      return token.type === "text" ? token.value : substituteGroup(groups, token.index);
    }).join("");
  }

  function replaceEditorMatch(all) {
    const replacementText = ((document.getElementById("replace-input") || {}).value) || "";
    if (!state.editorMatches.length) return;
    const preserve = findToggleOn("find-preserve");
    function preserveCase(template, original) {
      if (original && original === original.toUpperCase() && original !== original.toLowerCase()) return template.toUpperCase();
      if (original === String(original).toLowerCase()) return template.toLowerCase();
      if (original && original[0] === original[0].toUpperCase() && original.slice(1) === original.slice(1).toLowerCase()) {
        return template ? template[0].toUpperCase() + template.slice(1).toLowerCase() : template;
      }
      return template;
    }
    let text = els.editor.value;
    const matches = state.editorMatches.slice();
    if (all) {
      for (let i = matches.length - 1; i >= 0; i -= 1) {
        const m = matches[i];
        const start = typeof m === "number" ? m : m.start;
        const end = typeof m === "number" ? m + editorSearchValue().length : m.end;
        const original = text.slice(start, end);
        const rep = regexReplacement(replacementText, m, original, findToggleOn("find-regex"), preserve, preserveCase);
        adjustEditorFindScopeForReplace(start, end, rep.length);
        text = text.slice(0, start) + rep + text.slice(end);
      }
    } else {
      const idx = state.editorMatchIndex >= 0 ? state.editorMatchIndex : 0;
      const m = matches[idx];
      if (!m) return;
      const start = typeof m === "number" ? m : m.start;
      const end = typeof m === "number" ? m + editorSearchValue().length : m.end;
      const original = text.slice(start, end);
      const rep = regexReplacement(replacementText, m, original, findToggleOn("find-regex"), preserve, preserveCase);
      adjustEditorFindScopeForReplace(start, end, rep.length);
      text = text.slice(0, start) + rep + text.slice(end);
    }
    setEditorText(text, { immediate: true });
    markProgrammaticDirty();
    applyEditorSearch(editorSearchValue(), { silent: true });
  }

  // editor-search prev/next removed in v1.1.8

  document.getElementById("btn-format").addEventListener("click", formatEditor);
  document.getElementById("btn-minify").addEventListener("click", minifyEditor);
  (function bindConvertDropdown() {
    const btn = document.getElementById("btn-convert");
    const menu = document.getElementById("convert-menu");
    if (!btn || !menu) return;
    btn.addEventListener("click", function (ev) {
      ev.stopPropagation();
      const open = menu.hidden;
      menu.hidden = !open;
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    });
    document.addEventListener("click", function () {
      menu.hidden = true;
      btn.setAttribute("aria-expanded", "false");
    });
    menu.addEventListener("click", function (ev) {
      const li = ev.target.closest("[data-convert]");
      if (!li) return;
      const kind = li.getAttribute("data-convert");
      menu.hidden = true;
      btn.setAttribute("aria-expanded", "false");
      if (kind === "json") toJSONEditor();
      else if (kind === "python") toPythonEditor();
      else if (kind === "xml") convertEditor("xml");
      else if (kind === "yaml") convertEditor("yaml");
      else if (kind === "toml") convertEditor("toml");
    });
  })();
  document.getElementById("btn-clear").addEventListener("click", () => {
    flushEditorToActiveDoc();
    const doc = activeDoc();
    const hasContent = !!(doc && (doc.isDirty || doc.filePath || (doc.rawText && String(doc.rawText).trim()) || doc.jsonlMode));
    if (hasContent && !window.confirm("确定清空当前内容？已关联的文件路径也会解除。")) return;
    if (doc && doc.jsonlMode) clearJsonlMode(doc);
    setEditorText("", { clearFile: true, immediate: true });
    setStatus("已清空");
  });
  document.getElementById("btn-paste").addEventListener("click", pasteAndFormat);
  document.getElementById("btn-copy").addEventListener("click", () => {
    copyText(activeSaveText());
    setStatus("已复制全文", "ok");
  });

  function summarizeDiffValue(value) {
    if (value === undefined) return "—";
    try {
      const text = JSON.stringify(value);
      if (text == null) return String(value);
      return text.length > 80 ? text.slice(0, 77) + "..." : text;
    } catch (err) {
      return String(value);
    }
  }

  function tabIndexById(docId) {
    if (!docId) return -1;
    for (let i = 0; i < ws.tabs.length; i += 1) {
      if (ws.tabs[i].id === docId) return i;
    }
    return -1;
  }

  function parseDiffSelectId(selectEl) {
    if (!selectEl) return "";
    const raw = selectEl.value;
    return raw == null ? "" : String(raw);
  }

  function parseDiffSelectIndex(selectEl) {
    return tabIndexById(parseDiffSelectId(selectEl));
  }

  function fillDiffTabSelects(preferredLeftId, preferredRightId) {
    if (!els.diffLeftSelect || !els.diffRightSelect) return;
    const leftKeep =
      preferredLeftId != null && preferredLeftId !== ""
        ? String(preferredLeftId)
        : parseDiffSelectId(els.diffLeftSelect);
    const rightKeep =
      preferredRightId != null && preferredRightId !== ""
        ? String(preferredRightId)
        : parseDiffSelectId(els.diffRightSelect);
    const makeOptions = (selectEl, selectedId) => {
      selectEl.innerHTML = "";
      const empty = document.createElement("option");
      empty.value = "";
      empty.textContent = "（未选择）";
      selectEl.appendChild(empty);
      ws.tabs.forEach((doc, index) => {
        const opt = document.createElement("option");
        opt.value = doc.id;
        opt.textContent = tabDisplayName(doc, index);
        selectEl.appendChild(opt);
      });
      if (selectedId && tabIndexById(selectedId) >= 0) {
        selectEl.value = selectedId;
      } else {
        selectEl.value = "";
      }
    };
    makeOptions(els.diffLeftSelect, leftKeep);
    makeOptions(els.diffRightSelect, rightKeep);
  }

  function refreshExternalDiffSelects() {
    const leftText = els.diffLeftText ? els.diffLeftText.value : "";
    const rightText = els.diffRightText ? els.diffRightText.value : "";
    fillDiffTabSelects("", "");
    if (els.diffLeftSelect) els.diffLeftSelect.value = "";
    if (els.diffRightSelect) els.diffRightSelect.value = "";
    if (els.diffLeftText) els.diffLeftText.value = leftText;
    if (els.diffRightText) els.diffRightText.value = rightText;
  }

  function syncDiffPanelAfterTabsChange() {
    if (state.diffExternal === true) {
      refreshExternalDiffSelects();
      return;
    }
    if (!els.diffPanel || els.diffPanel.hidden) return;
    const leftId = parseDiffSelectId(els.diffLeftSelect);
    const rightId = parseDiffSelectId(els.diffRightSelect);
    fillDiffTabSelects(leftId, rightId);
    const leftIndex = parseDiffSelectIndex(els.diffLeftSelect);
    const rightIndex = parseDiffSelectIndex(els.diffRightSelect);
    if (leftIndex < 0 || rightIndex < 0) {
      state.diffCompare = null;
      state.diffSelectedPath = null;
      if (leftIndex < 0 && els.diffLeftText) els.diffLeftText.value = "";
      if (rightIndex < 0 && els.diffRightText) els.diffRightText.value = "";
      renderDiffRows();
      return;
    }
    loadDiffSideFromTab("left");
    loadDiffSideFromTab("right");
    scheduleDiffCompare();
  }

  function loadDiffSideFromTab(side) {
    const selectEl = side === "left" ? els.diffLeftSelect : els.diffRightSelect;
    const textEl = side === "left" ? els.diffLeftText : els.diffRightText;
    if (!selectEl || !textEl) return;
    const index = parseDiffSelectIndex(selectEl);
    if (index < 0 || index >= ws.tabs.length) {
      textEl.value = "";
      return;
    }
    if (index === ws.activeIndex) flushEditorToActiveDoc();
    const doc = ws.tabs[index];
    textEl.value = doc && doc.rawText != null ? String(doc.rawText) : "";
  }

  function renderDiffRows() {
    if (!els.diffRows) return;
    els.diffRows.innerHTML = "";
    const rows = state.diffCompare && state.diffCompare.rows ? state.diffCompare.rows : [];
    if (!rows.length) {
      const empty = document.createElement("div");
      empty.className = "diff-rows-empty";
      empty.textContent = state.diffCompare ? "无差异" : "选择两侧来源后对比";
      els.diffRows.appendChild(empty);
      return;
    }
    rows.forEach((row) => {
      const item = document.createElement("div");
      item.className = "diff-row";
      item.setAttribute("role", "option");
      item.dataset.path = row.path || "";
      item.dataset.kind = row.kind || "";
      if (state.diffSelectedPath != null && state.diffSelectedPath === row.path) {
        item.classList.add("is-selected");
      }
      const pathEl = document.createElement("span");
      pathEl.className = "diff-col-path";
      pathEl.textContent = row.path || "(root)";
      const kindEl = document.createElement("span");
      kindEl.className = "diff-col-kind";
      kindEl.textContent = row.kind || "";
      const leftEl = document.createElement("span");
      leftEl.className = "diff-col-left";
      leftEl.textContent = summarizeDiffValue(row.leftValue);
      leftEl.title = summarizeDiffValue(row.leftValue);
      const rightEl = document.createElement("span");
      rightEl.className = "diff-col-right";
      rightEl.textContent = summarizeDiffValue(row.rightValue);
      rightEl.title = summarizeDiffValue(row.rightValue);
      item.appendChild(pathEl);
      item.appendChild(kindEl);
      item.appendChild(leftEl);
      item.appendChild(rightEl);
      item.addEventListener("click", () => {
        state.diffSelectedPath = row.path;
        renderDiffRows();
      });
      els.diffRows.appendChild(item);
    });
  }

  function runDiffCompare(opts) {
    const options = opts || {};
    if (!Diff || typeof Diff.compare !== "function") {
      setStatus("Diff 模块未加载", "error");
      return false;
    }
    const leftText = els.diffLeftText ? els.diffLeftText.value : "";
    const rightText = els.diffRightText ? els.diffRightText.value : "";
    const leftIndex = parseDiffSelectIndex(els.diffLeftSelect);
    const rightIndex = parseDiffSelectIndex(els.diffRightSelect);
    if (state.diffExternal !== true) {
      if (leftIndex < 0 || rightIndex < 0) {
        state.diffCompare = null;
        state.diffSelectedPath = null;
        renderDiffRows();
        if (!options.silent) setStatus("请选择两个标签进行对比", "error");
        return false;
      }
      if (leftIndex === rightIndex && ws.tabs.length < 2) {
        state.diffCompare = null;
        state.diffSelectedPath = null;
        renderDiffRows();
        if (!options.silent) setStatus("请再打开一个标签后再对比", "error");
        return false;
      }
    }
    // 对比展示的格式化文本也用设置里的缩进。外部对比以前写死 4 空格。
    const indentKey = indentKeyOf(ws.tabs[leftIndex]);
    try {
      const result = Diff.compare(leftText, rightText, indentKey);
      state.diffCompare = result;
      if (
        state.diffSelectedPath != null &&
        !result.rows.some((row) => row.path === state.diffSelectedPath)
      ) {
        state.diffSelectedPath = null;
      }
      if (els.diffLeftText) els.diffLeftText.value = result.leftPretty;
      if (els.diffRightText) els.diffRightText.value = result.rightPretty;
      renderDiffRows();
      if (!options.silent) {
        setStatus(
          result.rows.length ? `发现 ${result.rows.length} 处差异` : "两侧相同",
          result.rows.length ? "ok" : "ok"
        );
      }
      return true;
    } catch (err) {
      state.diffCompare = null;
      state.diffSelectedPath = null;
      renderDiffRows();
      const side = err && err.side ? (err.side === "left" ? "左" : "右") : "";
      const message = err && err.message ? err.message : String(err);
      setStatus(side ? `${side}侧 JSON 无效: ${message}` : `对比失败: ${message}`, "error");
      return false;
    }
  }

  function scheduleDiffCompare() {
    clearTimeout(state.diffCompareTimer);
    state.diffCompareTimer = setTimeout(() => runDiffCompare({ silent: true }), 200);
  }

  function writeDiffValueToTab(tabIndex, value) {
    if (tabIndex < 0 || tabIndex >= ws.tabs.length) return "";
    const doc = ws.tabs[tabIndex];
    if (doc && doc.jsonlMode) {
      doc.jsonlMode = null;
      if (tabIndex === ws.activeIndex) updateJsonlChrome();
    }
    const indentKey = indentKeyOf(doc);
    const text = core.format(JSON.stringify(value), indentKey);
    Doc.setText(doc, text, { markDirty: true });
    if (tabIndex === ws.activeIndex) {
      els.editor.value = text;
      updateEditorLineNumbers();
      updateDirtyMark();
      scheduleParse(true);
    } else {
      updateDirtyMark();
    }
    schedulePersistSession();
    return text;
  }

  function applyDiffDirection(direction, all) {
    if (state.diffExternal === true) {
      setStatus("这次对比不能写回标签", "error");
      return;
    }
    if (!state.diffCompare) {
      setStatus("请先完成对比", "error");
      return;
    }
    const leftIndex = parseDiffSelectIndex(els.diffLeftSelect);
    const rightIndex = parseDiffSelectIndex(els.diffRightSelect);
    if (leftIndex < 0 || rightIndex < 0) {
      setStatus("请选择左右标签", "error");
      return;
    }
    let result;
    if (all) {
      result = Diff.applyAll(
        state.diffCompare.rows,
        direction,
        state.diffCompare.leftRoot,
        state.diffCompare.rightRoot
      );
    } else {
      const row = state.diffCompare.rows.find((r) => r.path === state.diffSelectedPath);
      if (!row) {
        setStatus("请先选中一条差异", "error");
        return;
      }
      result = Diff.apply(row, direction, state.diffCompare.leftRoot, state.diffCompare.rightRoot);
    }
    if (direction === "toLeft") {
      const text = writeDiffValueToTab(leftIndex, result.left);
      if (els.diffLeftText) els.diffLeftText.value = text;
    } else {
      const text = writeDiffValueToTab(rightIndex, result.right);
      if (els.diffRightText) els.diffRightText.value = text;
    }
    runDiffCompare({ silent: true });
    setStatus(all ? (direction === "toLeft" ? "已全部应用到左" : "已全部应用到右") : (direction === "toLeft" ? "已应用到左" : "已应用到右"), "ok");
  }

  function setDiffActionsHidden(isHidden) {
    const actions = document.querySelector(".diff-actions");
    if (!actions) return;
    actions.hidden = !!isHidden;
    actions.style.display = isHidden ? "none" : "";
  }

  function showPendingMcpDiff() {
    const services = window.services;
    if (!services || typeof services.takePendingDiff !== "function") return;
    const payload = services.takePendingDiff();
    if (payload) showDotJSONDiff(payload);
  }

  window.showDotJSONDiff = showDotJSONDiff;

  function showDotJSONDiff(payload) {
    const data = payload || {};
    state.diffExternal = true;
    state.diffSelectedPath = null;
    fillDiffTabSelects("", "");
    if (els.diffLeftSelect) els.diffLeftSelect.value = "";
    if (els.diffRightSelect) els.diffRightSelect.value = "";
    if (els.diffLeftText) els.diffLeftText.value = data.leftText == null ? "" : String(data.leftText);
    if (els.diffRightText) els.diffRightText.value = data.rightText == null ? "" : String(data.rightText);
    setDiffActionsHidden(true);
    els.diffPanel.hidden = false;
    const ok = runDiffCompare({ silent: true });
    if (!ok) return;
    const repaired = data.repairedLeft && data.repairedRight
      ? "左右已修复"
      : data.repairedLeft
        ? "左侧已修复"
        : data.repairedRight
          ? "右侧已修复"
          : "";
    const count = typeof data.rowCount === "number" ? data.rowCount : 0;
    const tail = count ? "，发现 " + count + " 处差异" : "，两侧相同";
    setStatus((repaired || "对比完成") + tail, "ok");
  }

  function openDiffPanel() {
    if (!els.diffPanel) return;
    state.diffExternal = false;
    setDiffActionsHidden(false);
    flushEditorToActiveDoc();
    const leftIndex = ws.activeIndex;
    let rightIndex = -1;
    if (ws.tabs.length >= 2) {
      rightIndex = leftIndex === 0 ? 1 : 0;
    }
    const leftId = ws.tabs[leftIndex] ? ws.tabs[leftIndex].id : "";
    const rightId = rightIndex >= 0 && ws.tabs[rightIndex] ? ws.tabs[rightIndex].id : "";
    fillDiffTabSelects(leftId, rightId);
    loadDiffSideFromTab("left");
    loadDiffSideFromTab("right");
    state.diffSelectedPath = null;
    els.diffPanel.hidden = false;
    if (rightIndex < 0) {
      state.diffCompare = null;
      renderDiffRows();
      setStatus("请再打开一个标签后再对比", "error");
      return;
    }
    runDiffCompare();
  }

  function closeDiffPanel() {
    if (!els.diffPanel) return;
    els.diffPanel.hidden = true;
    clearTimeout(state.diffCompareTimer);
    state.diffCompareTimer = null;
    state.diffExternal = false;
    setDiffActionsHidden(false);
  }

  document.getElementById("btn-diff").addEventListener("click", openDiffPanel);
  document.getElementById("diff-close").addEventListener("click", closeDiffPanel);
  document.getElementById("diff-left-current").addEventListener("click", () => {
    state.diffExternal = false;
    setDiffActionsHidden(false);
    if (!els.diffLeftSelect) return;
    const doc = activeDoc();
    els.diffLeftSelect.value = doc ? doc.id : "";
    loadDiffSideFromTab("left");
    runDiffCompare();
  });
  document.getElementById("diff-right-current").addEventListener("click", () => {
    state.diffExternal = false;
    setDiffActionsHidden(false);
    if (!els.diffRightSelect) return;
    const doc = activeDoc();
    els.diffRightSelect.value = doc ? doc.id : "";
    loadDiffSideFromTab("right");
    runDiffCompare();
  });
  if (els.diffLeftSelect) {
    els.diffLeftSelect.addEventListener("change", () => {
      const index = parseDiffSelectIndex(els.diffLeftSelect);
      if (state.diffExternal === true && index < 0) return;
      if (index >= 0) {
        state.diffExternal = false;
        setDiffActionsHidden(false);
      }
      loadDiffSideFromTab("left");
      runDiffCompare();
    });
  }
  if (els.diffRightSelect) {
    els.diffRightSelect.addEventListener("change", () => {
      const index = parseDiffSelectIndex(els.diffRightSelect);
      if (state.diffExternal === true && index < 0) return;
      if (index >= 0) {
        state.diffExternal = false;
        setDiffActionsHidden(false);
      }
      loadDiffSideFromTab("right");
      runDiffCompare();
    });
  }
  if (els.diffLeftText) {
    els.diffLeftText.addEventListener("input", scheduleDiffCompare);
  }
  if (els.diffRightText) {
    els.diffRightText.addEventListener("input", scheduleDiffCompare);
  }
  document.getElementById("diff-apply-left").addEventListener("click", () => {
    applyDiffDirection("toLeft", false);
  });
  document.getElementById("diff-apply-right").addEventListener("click", () => {
    applyDiffDirection("toRight", false);
  });
  document.getElementById("diff-apply-all-left").addEventListener("click", () => {
    applyDiffDirection("toLeft", true);
  });
  document.getElementById("diff-apply-all-right").addEventListener("click", () => {
    applyDiffDirection("toRight", true);
  });
  if (els.diffPanel) {
    els.diffPanel.addEventListener("click", (event) => {
      if (event.target === els.diffPanel) closeDiffPanel();
    });
  }

  document.getElementById("btn-new-tab").addEventListener("click", createNewTab);

  if (els.tabMenu) {
    els.tabMenu.addEventListener("click", (event) => {
      const item = event.target.closest("li[data-action]");
      if (!item) return;
      const index = state.tabMenuIndex;
      const action = item.dataset.action;
      hideTabMenu();
      if (index < 0) return;
      if (action === "rename") startRename(index);
      else if (action === "duplicate") duplicateTabAt(index);
      else if (action === "close") closeTabAt(index);
      else if (action === "close-others") closeOtherTabs(index);
    });
  }

  function isAllowedOpenName(name) {
    if (!name) return false;
    const lower = String(name).toLowerCase();
    return lower.endsWith(".json") || lower.endsWith(".jsonl");
  }

  function isJsonlFileName(name) {
    if (!name) return false;
    return String(name).toLowerCase().endsWith(".jsonl");
  }

  function openFileIntoWorkspace(filePath, fileName) {
    const content = pluginServices().readGrantedText(filePath);
    const resolvedName = fileName || filePath.split(/[/\\]/).pop();
    if (isJsonlFileName(resolvedName)) {
      const result = WS.openPath(ws, {
        filePath,
        fileName: resolvedName,
        rawText: content,
        indentKey: indentKeyForOpen(filePath),
      });
      if (!result.ok) return result;
      const doc = WS.activeDoc(ws);
      if (result.reused && !result.refreshed) {
        if (doc && !doc.jsonlMode) {
          const wasDirty = !!doc.isDirty;
          enterJsonlMode(doc.rawText == null ? "" : String(doc.rawText), {
            markSaved: !wasDirty,
            silent: true,
            recordIndex: 0,
          });
          if (wasDirty) Doc.markDirty(doc);
        }
      } else {
        enterJsonlMode(content, { markSaved: true, silent: true, judgeExpansion: true });
      }
      rememberRecent(filePath);
      return result;
    }
    if (looksLikeJsonl(content)) {
      const result = WS.openPath(ws, {
        filePath,
        fileName: resolvedName,
        rawText: content,
        indentKey: indentKeyForOpen(filePath),
      });
      if (!result.ok) return result;
      if (!(result.reused && !result.refreshed)) {
        enterJsonlMode(content, { markSaved: true, silent: true, judgeExpansion: true });
      } else {
        const doc = WS.activeDoc(ws);
        if (doc && !doc.jsonlMode) {
          const wasDirty = !!doc.isDirty;
          enterJsonlMode(doc.rawText == null ? "" : String(doc.rawText), {
            markSaved: !wasDirty,
            silent: true,
          });
          if (wasDirty) Doc.markDirty(doc);
        }
      }
      rememberRecent(filePath);
      return result;
    }
    pendingExpansionText = content;
    const indentKey = indentKeyForOpen(filePath);
    const formatted = maybeFormatText(content, indentKey);
    const result = WS.openPath(ws, {
      filePath,
      fileName: resolvedName,
      rawText: formatted.text,
      indentKey: indentKey,
    });
    if (!result.ok) return result;
    const doc = activeDoc();
    if (doc) clearJsonlMode(doc);
    rememberRecent(filePath);
    return result;
  }

  function openManyPaths(paths) {
    if (!paths || !paths.length) return;
    flushEditorToActiveDoc();
    let opened = 0;
    let truncated = false;
    let lastName = "";
    for (let i = 0; i < paths.length; i += 1) {
      const filePath = paths[i];
      if (!filePath) continue;
      const fileName = filePath.split(/[/\\]/).pop();
      try {
        const result = openFileIntoWorkspace(filePath, fileName);
        if (!result.ok) {
          if (result.error === "max tabs") {
            truncated = true;
            break;
          }
          setStatus("打开失败", "error");
          continue;
        }
        opened += 1;
        lastName = fileName;
      } catch (err) {
        setStatus(`打开失败: ${err.message || err}`, "error");
      }
    }
    bindActiveDocToEditor();
    syncDiffPanelAfterTabsChange();
    schedulePersistSession();
    if (truncated) {
      setStatus(
        opened
          ? `已打开 ${opened} 个文件，其余因标签上限（20）未打开`
          : "标签已达上限（20）",
        "error"
      );
    } else if (opened === 1) {
      setStatus(`已打开 ${lastName}`, "ok");
    } else if (opened > 1) {
      setStatus(`已打开 ${opened} 个文件`, "ok");
    }
  }

  function openJsonViaDialog() {
    if (!pluginServices() || typeof pluginServices().openJsonFiles !== "function") {
      setStatus("当前环境不支持打开文件", "error");
      return;
    }
    try {
      const paths = pluginServices().openJsonFiles();
      if (!paths || !paths.length) return;
      openManyPaths(paths);
    } catch (err) {
      setStatus(`打开失败: ${err.message || err}`, "error");
    }
  }

  function activeSaveText() {
    const doc = activeDoc();
    if (doc && doc.jsonlMode) {
      flushJsonlRecordToBuffer();
      return jsonlFullText(doc);
    }
    return els.editor.value;
  }

  function rememberSavedFile(saved, text) {
    const doc = activeDoc();
    if (doc) {
      Doc.setText(doc, text, { markDirty: false });
      Doc.setFile(doc, {
        filePath: saved,
        fileName: saved.split(/[/\\]/).pop(),
      });
      Doc.markSaved(doc);
    }
    rememberRecent(saved);
    updateDirtyMark();
  }

  function saveDocumentAs() {
    const doc = activeDoc();
    if (!pluginServices() || typeof pluginServices().saveTextFile !== "function") {
      setStatus("当前环境不支持另存为", "error");
      return;
    }
    try {
      const defaultName =
        (doc && doc.fileName) || (doc && doc.jsonlMode ? "untitled.jsonl" : "untitled.json");
      const text = activeSaveText();
      const saved = pluginServices().saveTextFile({
        title: "另存为",
        defaultPath: defaultName,
        content: text,
      });
      if (!saved) return;
      rememberSavedFile(saved, text);
      setStatus(`已另存为 ${doc ? doc.fileName : ""}`, "ok");
    } catch (err) {
      setStatus(`另存为失败: ${err.message || err}`, "error");
    }
  }

  function saveDocument() {
    const doc = activeDoc();
    if (!doc || !doc.filePath) return saveDocumentAs();
    // 未修改时不写盘：避免「打开后直接 ⌘S」改写原始字节。
    if (!doc.isDirty) {
      setStatus("没有需要保存的更改");
      return;
    }
    if (!pluginServices() || typeof pluginServices().writeGrantedText !== "function") {
      setStatus("当前环境不支持保存", "error");
      return;
    }
    try {
      const text = activeSaveText();
      pluginServices().writeGrantedText(doc.filePath, text);
      Doc.setText(doc, text, { markDirty: false });
      Doc.markSaved(doc);
      rememberRecent(doc.filePath);
      updateDirtyMark();
      setStatus(`已保存 ${doc.fileName}`, "ok");
    } catch (err) {
      const unauthorized = err && err.message === "路径未授权";
      setStatus(
        unauthorized ? "该文件尚未授权，请使用「另存为」重新选择位置" : `保存失败: ${err.message || err}`,
        "error"
      );
    }
  }

  function exportJsonViaDialog() {
    const doc = activeDoc();
    if (!pluginServices() || typeof pluginServices().saveTextFile !== "function") {
      copyText(activeSaveText());
      setStatus("已复制（无保存对话框时回退为复制）", "ok");
      return;
    }
    try {
      const defaultName =
        (doc && doc.fileName) || (doc && doc.jsonlMode ? "untitled.jsonl" : "untitled.json");
      const text = activeSaveText();
      const saved = pluginServices().saveTextFile({
        title: "导出 JSON",
        defaultPath: defaultName,
        content: text,
      });
      if (!saved) return;
      rememberSavedFile(saved, text);
      setStatus(`已导出 ${doc ? doc.fileName : ""}`, "ok");
    } catch (err) {
      setStatus(`导出失败: ${err.message || err}`, "error");
    }
  }

  document.getElementById("btn-open").addEventListener("click", openJsonViaDialog);
  const jsonlPrev = document.getElementById("jsonl-prev");
  const jsonlNext = document.getElementById("jsonl-next");
  const jsonlExit = document.getElementById("jsonl-exit");
  const jsonlEnter = document.getElementById("jsonl-enter");
  if (jsonlPrev) {
    jsonlPrev.addEventListener("click", () => {
      const doc = activeDoc();
      if (!doc || !doc.jsonlMode) return;
      showJsonlRecord(doc.jsonlMode.recordIndex - 1);
    });
  }
  if (jsonlNext) {
    jsonlNext.addEventListener("click", () => {
      const doc = activeDoc();
      if (!doc || !doc.jsonlMode) return;
      showJsonlRecord(doc.jsonlMode.recordIndex + 1);
    });
  }
  if (jsonlExit) {
    jsonlExit.addEventListener("click", () => {
      exitJsonlMode();
    });
  }
  if (jsonlEnter) {
    jsonlEnter.addEventListener("click", () => {
      enterJsonlFromFullEditor();
    });
  }
  document.getElementById("btn-settings").addEventListener("click", openSettingsPanel);
  const settingsSaveClose = document.getElementById("settings-save-close");
  if (settingsSaveClose) {
    settingsSaveClose.addEventListener("click", saveAndCloseSettings);
  }
  const settingsDismiss = document.getElementById("settings-dismiss");
  if (settingsDismiss) {
    settingsDismiss.addEventListener("click", discardAndCloseSettings);
  }
  if (els.settingsPanel) {
    els.settingsPanel.addEventListener("click", (event) => {
      if (event.target === els.settingsPanel) discardAndCloseSettings();
    });
  }
  if (els.btnRecent) {
    els.btnRecent.addEventListener("click", (event) => {
      event.stopPropagation();
      if (els.recentMenu && !els.recentMenu.hidden) hideRecentMenu();
      else showRecentMenu();
    });
  }
  if (els.recentMenu) {
    els.recentMenu.addEventListener("click", (event) => {
      const item = event.target.closest("li[data-path]");
      if (!item) return;
      const filePath = item.dataset.path;
      hideRecentMenu();
      openRecentPath(filePath);
    });
  }
  document.getElementById("btn-save").addEventListener("click", saveDocument);
  document.getElementById("btn-save-as").addEventListener("click", saveDocumentAs);
  document.getElementById("btn-export").addEventListener("click", exportJsonViaDialog);

  els.treeSearch.addEventListener("input", () => {
    clearTimeout(state.searchTimer);
    state.searchTimer = setTimeout(() => {
      saveSearchToDoc(activeDoc());
      applySearch(els.treeSearch.value, { silent: true });
      state.treeSearchApplied = els.treeSearch.value;
    }, 200);
  });

  els.treeSearch.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      clearTimeout(state.searchTimer);
      const q = els.treeSearch.value;
      if (!q.trim()) return;
      if (!state.matches.length || state.treeSearchApplied !== q) {
        applySearch(q, { silent: true });
        state.treeSearchApplied = q;
        if (state.matches.length) {
          state.matchIndex = event.shiftKey ? state.matches.length - 1 : 0;
          expandToMatch(state.matches[state.matchIndex].id);
          updateSearchCount();
          renderTree();
        }
      } else {
        gotoMatch(event.shiftKey ? -1 : 1);
      }
    }
  });

  document.getElementById("search-prev").addEventListener("click", () => gotoMatch(-1));
  document.getElementById("search-next").addEventListener("click", () => gotoMatch(1));

  function updateTreeSelection() {
    if (!els.tree) return;
    els.tree.querySelectorAll(".tree-node").forEach(function (row) {
      row.classList.toggle("is-selected", row.dataset.id === state.selectedId);
    });
  }

  els.tree.addEventListener("click", (event) => {
    const row = event.target.closest(".tree-node");
    if (!row) return;
    const id = row.dataset.id;
    state.selectedId = id;
    if (event.target.classList.contains("tree-twistie")) {
      const node = nodeById(id);
      if (node && node.children.length) toggleExpand(id);
      else updateTreeSelection();
      return;
    }
    // detail===2：双击展开/收起；单击只改选中，避免整树重绘打断 dblclick
    if (event.detail === 2) {
      const node = nodeById(id);
      if (node && node.children.length) {
        toggleExpand(id);
        return;
      }
    }
    updateTreeSelection();
  });

  els.tree.addEventListener("contextmenu", (event) => {
    const row = event.target.closest(".tree-node");
    if (!row) return;
    event.preventDefault();
    state.selectedId = row.dataset.id;
    renderTree();
    showMenu(event.clientX, event.clientY, row.dataset.id);
  });

  els.tree.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "f") {
      event.preventDefault();
      els.treeSearch.focus();
      els.treeSearch.select();
    }
  });

  els.menu.addEventListener("click", (event) => {
    const item = event.target.closest("li[data-action]");
    if (!item) return;
    const node = nodeById(state.contextNodeId);
    hideMenu();
    if (!node) return;
    const action = item.dataset.action;
    if (action === "copy-key") {
      copyText(node.key);
      setStatus("已复制 Key", "ok");
    } else if (action === "copy-value") {
      copyText(core.copyValueText(node));
      setStatus("已复制 Value", "ok");
    } else if (action === "copy-path") {
      copyText(node.jsonPath);
      setStatus("已复制 JSON Path", "ok");
    } else if (action === "expand-all") {
      if (!state.root) return;
      treeEdit.descendantIds(state.root, node.id).forEach((id) => state.expanded.add(id));
      persistExpandedToDoc();
      renderTree();
      setStatus("已全部展开", "ok");
    } else if (action === "collapse-all") {
      if (!state.root) return;
      const ids = treeEdit.descendantIds(state.root, node.id);
      ids.forEach((id) => {
        if (id === "0") return;
        state.expanded.delete(id);
      });
      if (!state.expanded.has("0")) state.expanded.add("0");
      renderTree();
      setStatus("已全部收起", "ok");
    } else if (action === "unwrap-node") {
      const treeEdit = globalThis.DotJSONTreeEdit;
      if (!treeEdit || !state.root || !state.contextNodeId) return;
      const result = treeEdit.unwrapNodeById(state.root, state.contextNodeId);
      if (!result.ok) {
        const map = {
          noChildren: "没有子节点，无法 Unwrap。",
          rootAlreadyList: "根节点已经是列表。",
          arrayItem: "数组项不能 Unwrap。",
          arrayNode: "数组节点不能 Unwrap。",
          missing: "找不到该节点。"
        };
        let msg = map[result.error] || "无法 Unwrap。";
        if (String(result.error || "").indexOf("keyConflict:") === 0) {
          msg = "键名冲突：" + String(result.error).slice("keyConflict:".length);
        }
        setStatus(msg, "error");
        return;
      }
      try {
        const indentKey = indentKeyOf(activeDoc());
        const text = core.format(JSON.stringify(result.value), indentKey);
        setEditorText(text, { immediate: true });
        markProgrammaticDirty();
        setStatus("已 Unwrap Node", "ok");
      } catch (err) {
        setStatus(err.message || String(err), "error");
      }
    } else if (action === "delete-node") {
      if (!state.root) return;
      if (node.id === "0" || node.id === state.root.id) {
        setStatus("无法删除根节点", "error");
        return;
      }
      if (!window.confirm("删除该节点及其子节点？")) return;
      const result = treeEdit.deleteNodeById(state.root, node.id);
      if (!result.ok) {
        setStatus(
          result.error === "cannotDeleteRoot" ? "无法删除根节点" : result.error || "删除失败",
          "error"
        );
        return;
      }
      try {
        const text = core.format(JSON.stringify(result.value), indentKeyOf(activeDoc()));
        setEditorText(text, { immediate: true });
        markProgrammaticDirty();
        if (state.selectedId === node.id) state.selectedId = null;
        setStatus("已删除节点", "ok");
      } catch (err) {
        setStatus(err.message || String(err), "error");
      }
    }
  });

  document.addEventListener("click", (event) => {
    if (!els.menu.hidden && !els.menu.contains(event.target)) hideMenu();
    if (els.tabMenu && !els.tabMenu.hidden && !els.tabMenu.contains(event.target)) hideTabMenu();
    if (
      els.recentMenu &&
      !els.recentMenu.hidden &&
      !els.recentMenu.contains(event.target) &&
      event.target !== els.btnRecent
    ) {
      hideRecentMenu();
    }
  });

  // splitter
  (() => {
    let dragging = false;
    els.splitter.addEventListener("mousedown", (event) => {
      dragging = true;
      event.preventDefault();
    });
    window.addEventListener("mousemove", (event) => {
      if (!dragging) return;
      const bounds = document.querySelector(".panes").getBoundingClientRect();
      const width = Math.min(Math.max(event.clientX - bounds.left, 180), bounds.width - 200);
      els.editorPane.style.width = `${width}px`;
    });
    window.addEventListener("mouseup", () => {
      dragging = false;
    });
  })();

  function handlePluginEnter(action) {
    const code = action && action.code;
    const type = action && action.type;
    const payload = action && action.payload;

    if (code === "dotjson-file" || type === "files") {
      if (!deferMcpDiff) showPendingMcpDiff();
      return;
    }

    // 关键词进入（code=dotjson, type=text）时 payload 常为匹配词本身（如 "json"），
    // 不能当内容写入；仅选中文本 / over / regex 才载入。
    const isTextPayload =
      code === "dotjson-text" || type === "over" || type === "regex";
    if (isTextPayload && typeof payload === "string" && payload.trim()) {
      flushEditorToActiveDoc();
      const reuseIndex = WS.findReusableEmptyIndex(ws);
      if (reuseIndex >= 0) {
        WS.activate(ws, reuseIndex);
        Pref.applyToNewDoc(WS.activeDoc(ws), prefs);
      } else {
        const created = WS.newTab(ws);
        if (!created.ok) {
          setStatus("标签已达上限（20）", "error");
          if (!deferMcpDiff) showPendingMcpDiff();
          return;
        }
        Pref.applyToNewDoc(WS.activeDoc(ws), prefs);
      }
      const indentKey = indentKeyOf(WS.activeDoc(ws));
      const result = maybeFormatText(payload, indentKey);
      setEditorText(result.text, { clearFile: true, immediate: true });
      syncDiffPanelAfterTabsChange();
      schedulePersistSession();
      if (result.formatted) {
        setStatus(
          result.repaired ? "已载入并修复格式化" : "已载入并格式化",
          "ok"
        );
      } else if (prefs.autoFormat) {
        setStatus("已载入（未格式化）。可点击「格式化」尝试修复", "error");
      } else {
        setStatus("已载入选中文本", "ok");
      }
    }
    if (!deferMcpDiff) showPendingMcpDiff();
  }

  function openEnteredFileList(files) {
    const paths = [];
    (files || []).forEach(function (file) {
      const filePath = file && file.path;
      const name = (file && file.name) || (filePath ? String(filePath).split(/[/\\]/).pop() : "");
      if (!filePath || !isAllowedOpenName(name)) return;
      paths.push(filePath);
    });
    if (!paths.length) {
      setStatus("没有可打开的 JSON / JSONL 文件", "error");
      return;
    }
    openManyPaths(paths);
  }

  function handleEnteredFiles(files) {
    if (!pluginReady) {
      pendingEnteredFiles = files;
      return;
    }
    openEnteredFileList(files);
  }

  if (window.utools && typeof utools.onPluginReady !== "function") {
    pluginReady = true;
  }

  if (pluginServices() && typeof pluginServices().onEnteredFiles === "function") {
    pluginServices().onEnteredFiles(handleEnteredFiles);
  }
  if (pluginServices() && typeof pluginServices().onPluginAction === "function") {
    pluginServices().onPluginAction(onPluginEnter);
  }

  if (window.utools) {
    if (typeof utools.onPluginReady === "function") {
      utools.onPluginReady(restoreSession);
    }
    if (typeof utools.onPluginOut === "function") {
      utools.onPluginOut(() => {
        if (sessionWriteTimer) {
          clearTimeout(sessionWriteTimer);
          sessionWriteTimer = null;
        }
        persistSession();
      });
    }
  }

  loadPreferences();

  // 开发态：无内容时给一个示例，方便浏览器直接打开自检
  if (!window.utools && !els.editor.value) {
    setEditorText('{"hello":"DotJSON","items":[1,true,null]}', { immediate: true });
  } else {
    bindActiveDocToEditor();
  }
  updateEditorLineNumbers();
  renderTabs();
  updateJsonlChrome();
})();
