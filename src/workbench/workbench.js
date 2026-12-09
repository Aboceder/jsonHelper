(() => {
  var HTML = window.JSONHelper;
  var SEARCH_DELAY = 120;
  var PENDING_JSON_KEY = "jsonHelperPending";

  var root = document.querySelector(".workbench-root");
  var surface = document.getElementById("workbenchSurface");
  var input = document.getElementById("jsonInput");
  var mount = document.getElementById("viewerMount");
  var statusText = document.getElementById("statusText");
  var searchInput = document.getElementById("searchInput");
  var escapeButton = document.getElementById("escapeButton");
  var modeButton = document.getElementById("modeButton");
  var treeButton = document.getElementById("treeButton");
  var rawButton = document.getElementById("rawButton");
  var collapseSelect = document.getElementById("collapseSelect");
  var copyButton = document.getElementById("copyButton");
  var clearButton = document.getElementById("clearButton");
  var themeButton = document.getElementById("themeButton");
  var exitButton = document.getElementById("exitButton");

  var isEmbedded = window.parent !== window;
  var currentRoot = null;
  var debounceTimer = 0;
  var searchTimer = 0;
  var MAX_DROP_BYTES = 32 * 1024 * 1024;

  var state = {
    rawJson: "",
    data: null,
    formattedJson: null,
    summary: "",
    isRawMode: false,
    // null = 全部展开；数字 = 只展开前 N 层（0 = 全部折叠）
    collapseLevel: null,
    isEditing: true,
    isDark: true,
    shouldResolveEscapes: false,
    matchIndex: -1,
    searchedKeyword: "",
  };

  var settings = HTML.readStoredSettings();
  state.isDark = settings.theme !== "light";
  state.shouldResolveEscapes = settings.resolveEscapes;
  applyTheme();

  treeButton.addEventListener("click", () => setRawMode(false));
  rawButton.addEventListener("click", () => setRawMode(true));

  escapeButton.addEventListener("click", () => {
    state.shouldResolveEscapes = !state.shouldResolveEscapes;
    HTML.writeStoredSettings({ resolveEscapes: state.shouldResolveEscapes });
    syncControls();

    // 已经在看渲染结果就地重渲染，避免"开关打开了但界面没变化"的困惑。
    if (!state.isEditing && input.value.trim()) {
      renderFromInput();
      return;
    }

    setStatus(
      state.shouldResolveEscapes ? "转义解析已开启" : "转义解析已关闭",
      "ok",
    );
  });

  modeButton.addEventListener("click", () => {
    if (state.isEditing) {
      renderFromInput();
      return;
    }

    showEditor();
  });

  copyButton.addEventListener("click", () => {
    var text = state.isRawMode ? state.rawJson : getFormattedJson();
    var message = state.isRawMode ? "已复制原文" : "已复制 JSON";

    HTML.copyText(text).then((copied) => {
      if (!copied) {
        setStatus("复制失败，请手动选择文本", "error");
        return;
      }

      setStatus(message, "ok");
      if (currentRoot) {
        HTML.showToast(currentRoot, message);
      }
    });
  });

  themeButton.addEventListener("click", () => {
    state.isDark = !state.isDark;
    applyTheme();
    HTML.writeStoredSettings({ theme: state.isDark ? "dark" : "light" });
    syncControls();
  });

  clearButton.addEventListener("click", () => {
    input.value = "";
    searchInput.value = "";
    renderEmptyState();
    setStatus("等待输入");
    input.focus();
  });

  collapseSelect.addEventListener("change", () => {
    var value = collapseSelect.value;
    // 下拉是"执行一次"的命令，选完复位。
    collapseSelect.value = "";

    if (!currentRoot || !value) {
      return;
    }

    if (value === "all") {
      state.collapseLevel = null;
      HTML.setCollapsed(currentRoot, false);
    } else {
      state.collapseLevel = Number(value);
      HTML.collapseToDepth(currentRoot, state.collapseLevel);
    }

    syncControls();
  });

  searchInput.addEventListener("input", () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(runSearch, SEARCH_DELAY);
  });

  searchInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") {
      return;
    }

    event.preventDefault();
    window.clearTimeout(searchTimer);

    // 防抖还没跑完就按 Enter 时，先把当前关键词应用上再跳。
    if (state.searchedKeyword !== searchInput.value.trim()) {
      runSearch();
    }
    jumpToMatch(event.shiftKey ? -1 : 1);
  });

  input.addEventListener("input", () => {
    window.clearTimeout(debounceTimer);
    syncSurfaceState();

    if (!input.value.trim()) {
      debounceTimer = window.setTimeout(() => {
        renderEmptyState();
        setStatus("等待输入");
      }, SEARCH_DELAY);
      return;
    }

    if (!state.isEditing) {
      showEditor();
    }
    setStatus("编辑中 · ⌘/Ctrl + Enter 渲染");
  });

  // 拖入 .json 文件直接读取渲染，省掉「打开→全选→复制→粘贴」。
  ["dragenter", "dragover"].forEach((type) => {
    surface.addEventListener(type, (event) => {
      if (!hasDraggedFile(event)) {
        return;
      }

      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      surface.classList.add("is-dragover");
    });
  });

  surface.addEventListener("dragleave", (event) => {
    if (event.target !== surface && surface.contains(event.relatedTarget)) {
      return;
    }

    surface.classList.remove("is-dragover");
  });

  surface.addEventListener("drop", (event) => {
    if (!hasDraggedFile(event)) {
      return;
    }

    event.preventDefault();
    surface.classList.remove("is-dragover");
    loadDroppedFile(event.dataTransfer.files[0]);
  });

  function hasDraggedFile(event) {
    var types = event.dataTransfer && event.dataTransfer.types;
    return Boolean(types) && Array.prototype.indexOf.call(types, "Files") >= 0;
  }

  function loadDroppedFile(file) {
    if (!file) {
      return;
    }

    if (file.size > MAX_DROP_BYTES) {
      setStatus(
        "文件超过 " + HTML.formatBytes(MAX_DROP_BYTES) + "，放弃读取",
        "error",
      );
      return;
    }

    file
      .text()
      .then((text) => {
        input.value = text;
        syncSurfaceState();
        renderFromInput();
      })
      .catch(() => {
        setStatus("读取文件失败", "error");
      });
  }

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      if (searchInput.value) {
        searchInput.value = "";
        runSearch();
        return;
      }

      if (isEmbedded) {
        requestExit();
      }
      return;
    }

    if (!(event.metaKey || event.ctrlKey)) {
      return;
    }

    if (event.key === "Enter") {
      event.preventDefault();
      renderFromInput();
      return;
    }

    if (
      (event.key === "f" || event.key === "F") &&
      currentRoot &&
      !state.isEditing &&
      !state.isRawMode
    ) {
      event.preventDefault();
      searchInput.focus();
      searchInput.select();
    }
  });

  if (isEmbedded) {
    exitButton.hidden = false;
    exitButton.addEventListener("click", requestExit);
  }

  syncControls();
  renderEmptyState();
  loadInitialJson();

  if (!isEmbedded) {
    input.focus();
  }

  function requestExit() {
    if (!isEmbedded) {
      return;
    }

    window.parent.postMessage({ type: "json-helper-exit" }, "*");
  }

  function renderFromInput() {
    var rawText = input.value.trim();
    if (!rawText) {
      renderEmptyState();
      setStatus("等待输入");
      return;
    }

    try {
      var data = parseInputData(rawText);
      applyRenderStatus("", renderJsonDocument(rawText, data));
    } catch (error) {
      showParseError(error, rawText, !state.shouldResolveEscapes);
    }
  }

  // 解析失败时把光标（选中 1 个字符）放到 JSON.parse 报的位置上，
  // 省得自己在几 MB 文本里找第 8123 个字符。
  function showParseError(error, rawText, canLocate) {
    var message = (error && error.message) || "不是合法 JSON";

    showEditor();
    setStatus(message, "error");

    if (!canLocate || !input.setSelectionRange) {
      return;
    }

    var matched = /position (\d+)/i.exec(message);
    if (!matched) {
      return;
    }

    var position = Math.min(Number(matched[1]), Math.max(0, rawText.length - 1));
    input.setSelectionRange(position, Math.min(position + 1, rawText.length));
    input.focus();
  }

  function prepareInputForRender(rawText) {
    return state.shouldResolveEscapes
      ? HTML.parseEscapedInput(rawText)
      : rawText;
  }

  function parseInputData(rawText) {
    // 约定:解析失败时抛出,由调用方(renderFromInput / renderImportedJson)try/catch。
    // pi-lens-ignore: unchecked-throwing-call-js
    return JSON.parse(prepareInputForRender(rawText));
  }

  function loadInitialJson() {
    if (isEmbedded) {
      listenForEmbeddedJson();
      return;
    }

    readPendingJson()
      .then((pending) => {
        if (pending && pending.text) {
          renderImportedJson(
            pending.text,
            pending.sourceUrl ? "已从当前页面渲染 " : "已渲染 ",
          );
          return;
        }

        return renderClipboardJsonOnOpen();
      })
      .catch(() => {
        renderClipboardJsonOnOpen();
      });
  }

  function listenForEmbeddedJson() {
    window.addEventListener("message", (event) => {
      var data = event.data;
      if (!data || data.type !== "json-helper-init") {
        return;
      }

      renderImportedJson(
        data.text,
        data.sourceUrl ? "已从当前页面渲染 " : "已渲染 ",
      );
    });

    // 告知父页面当前主题，由它决定 iframe 的底色后再显示，避免闪一下。
    window.parent.postMessage(
      { type: "json-helper-ready", theme: state.isDark ? "dark" : "light" },
      "*",
    );
  }

  function readPendingJson() {
    if (!chrome.storage || !chrome.storage.session) {
      return Promise.resolve(null);
    }

    return new Promise((resolve) => {
      chrome.storage.session.get(PENDING_JSON_KEY, (result) => {
        if (chrome.runtime && chrome.runtime.lastError) {
          resolve(null);
          return;
        }

        var pending = result && result[PENDING_JSON_KEY];
        chrome.storage.session.remove(PENDING_JSON_KEY, () => {
          resolve(pending || null);
        });
      });
    });
  }

  function renderImportedJson(rawText, statusPrefix) {
    var text = String(rawText || "").trim();
    if (!text || input.value.trim()) {
      return false;
    }

    input.value = text;
    try {
      var data = parseInputData(text);
      applyRenderStatus(statusPrefix, renderJsonDocument(text, data));
      return true;
    } catch (error) {
      showParseError(error, text, !state.shouldResolveEscapes);
      return true;
    }
  }

  function renderClipboardJsonOnOpen() {
    if (!navigator.clipboard || !navigator.clipboard.readText) {
      return Promise.resolve();
    }

    return navigator.clipboard
      .readText()
      .then((clipboardText) => {
        renderImportedJson(clipboardText, "已从剪切板渲染 ");
      })
      .catch(() => {
        // 无剪切板权限或剪切板不是 JSON 时,保持等待输入。
      });
  }

  function renderEmptyState() {
    mount.textContent = "";
    mount.hidden = true;
    currentRoot = null;
    state.rawJson = "";
    state.data = null;
    state.formattedJson = null;
    state.summary = "";
    state.isRawMode = false;
    state.collapseLevel = null;
    state.isEditing = true;
    state.matchIndex = -1;
    state.searchedKeyword = "";
    input.hidden = false;
    syncControls();
    syncSurfaceState();
  }

  // 输入框 / 空态 / 渲染结果三者的显隐统一在这里收口，避免各处零散改 class。
  function syncSurfaceState() {
    var hasText = Boolean(input.value.trim());
    surface.classList.toggle("has-content", hasText);
    surface.classList.toggle(
      "is-viewing",
      Boolean(currentRoot) && !state.isEditing,
    );
  }

  function renderJsonDocument(rawJson, data) {
    var startedAt = Date.now();

    // 同一份内容重渲染（切换解析转义等）时保留滚动位置。
    var previousBody = mount.querySelector(".workbench-result-body");
    var keepScroll =
      previousBody && state.rawJson === rawJson ? previousBody.scrollTop : 0;

    mount.textContent = "";
    mount.hidden = false;
    input.hidden = true;

    state.rawJson = rawJson;
    state.data = data;
    // 序列化留给复制按钮，几 MB 的 JSON 不必在渲染时先 stringify 一遍。
    state.formattedJson = null;
    state.isEditing = false;

    var result = HTML.createElement("main", {
      className: "workbench-result jh-root",
    });
    HTML.applyTheme(result, state.isDark);

    var body = HTML.createElement("section", {
      className: "workbench-result-body",
    });
    var treeView = HTML.createElement("div", {
      className: "workbench-tree-view jh-tree-view",
      role: "tree",
      ariaLabel: "格式化 JSON",
    });
    var rawView = HTML.createElement("pre", {
      className: "workbench-raw-view jh-raw-view",
      text: rawJson,
    });

    rawView.hidden = !state.isRawMode;
    treeView.hidden = state.isRawMode;

    var budget = HTML.createBudget();
    treeView.appendChild(
      HTML.renderValue(data, "", "$", true, {
        enableInlineDecode: true,
        budget: budget,
        onTreeGrow: function () {
          if (searchInput.value.trim()) {
            runSearch();
          }
        },
      }),
    );

    body.append(treeView, rawView);
    result.append(body, HTML.createToast());
    mount.appendChild(result);
    currentRoot = result;

    if (keepScroll) {
      body.scrollTop = keepScroll;
    }

    if (state.collapseLevel !== null) {
      HTML.collapseToDepth(result, state.collapseLevel);
    }

    var elapsed = Math.max(1, Date.now() - startedAt);
    var truncated = Boolean(
      result.querySelector(".jh-more") || result.querySelector(".jh-note"),
    );
    state.summary =
      "已渲染 " +
      HTML.formatBytes(rawJson.length) +
      " · " +
      formatCount(budget.used) +
      (truncated ? "+" : "") +
      " 节点 · 层级 " +
      budget.maxDepth +
      " · " +
      elapsed +
      " ms";

    syncControls();
    syncSurfaceState();
    return state.summary;
  }

  // 渲染结束后统一更新状态：有搜索词时以过滤结果为准。
  function applyRenderStatus(prefix, summary) {
    if (searchInput.value.trim()) {
      runSearch();
      return;
    }

    setStatus(prefix + summary, "ok");
  }

  function showEditor() {
    state.isEditing = true;
    input.hidden = false;
    mount.hidden = true;
    syncControls();
    syncSurfaceState();
    input.focus();
  }

  function setRawMode(next) {
    if (!currentRoot || state.isRawMode === next) {
      return;
    }

    state.isRawMode = next;
    var treeView = currentRoot.querySelector(".jh-tree-view");
    var rawView = currentRoot.querySelector(".jh-raw-view");
    if (treeView) {
      treeView.hidden = next;
    }
    if (rawView) {
      rawView.hidden = !next;
    }

    syncControls();
  }

  /** 在可见命中之间循环跳转，Enter / Shift+Enter 触发。 */
  function jumpToMatch(step) {
    if (!currentRoot) {
      return;
    }

    var matches = currentRoot.querySelectorAll(
      ".jh-match:not(.jh-hidden-by-search)",
    );
    if (matches.length === 0) {
      return;
    }

    if (state.matchIndex < 0) {
      // 首次跳转：向下从第一个开始，向上从最后一个开始。
      state.matchIndex = step < 0 ? matches.length - 1 : 0;
    } else {
      state.matchIndex =
        (state.matchIndex + step + matches.length) % matches.length;
    }

    var node = matches[state.matchIndex];
    var row = node.classList.contains("jh-row")
      ? node
      : node.firstElementChild;
    if (!row) {
      return;
    }

    var previous = currentRoot.querySelector(".jh-current-match");
    if (previous) {
      previous.classList.remove("jh-current-match");
    }
    row.classList.add("jh-current-match");

    if (row.scrollIntoView) {
      row.scrollIntoView({ block: "nearest" });
    }

    setStatus(
      "匹配 " + matches.length + " 处 · 第 " + (state.matchIndex + 1) + " 个",
      "ok",
    );
  }

  function runSearch() {
    if (!currentRoot) {
      return;
    }

    state.matchIndex = -1;
    var previousMatch = currentRoot.querySelector(".jh-current-match");
    if (previousMatch) {
      previousMatch.classList.remove("jh-current-match");
    }

    var keyword = searchInput.value;
    state.searchedKeyword = keyword.trim();
    var matches = HTML.filterTree(currentRoot, keyword);

    if (!keyword.trim()) {
      setStatus(state.summary, "ok");
      return;
    }

    // 搜索会把命中分支展开，折叠状态以实际显示为准。
    state.collapseLevel = null;

    // 分批渲染没展开的部分不参与搜索，说清楚，别让人以为真的没有。
    var pending = currentRoot.querySelector(".jh-more")
      ? "（未渲染部分未搜索）"
      : "";
    setStatus(
      matches > 0
        ? "匹配 " + matches + " 处" + pending
        : "没有匹配 \"" + keyword + "\"" + pending,
      matches > 0 ? "ok" : "error",
    );
    syncControls();
  }

  function syncControls() {
    var viewing = Boolean(currentRoot) && !state.isEditing;
    var canSearch = viewing && !state.isRawMode;

    searchInput.disabled = !canSearch;
    treeButton.disabled = !viewing;
    rawButton.disabled = !viewing;
    copyButton.disabled = !viewing;
    collapseSelect.disabled = !viewing || state.isRawMode;

    treeButton.setAttribute("aria-pressed", String(viewing && !state.isRawMode));
    rawButton.setAttribute("aria-pressed", String(viewing && state.isRawMode));

    escapeButton.setAttribute(
      "aria-pressed",
      String(state.shouldResolveEscapes),
    );

    modeButton.textContent = state.isEditing ? "渲染" : "编辑";
    modeButton.title = state.isEditing
      ? "渲染当前输入（⌘/Ctrl + Enter）"
      : "回到编辑";

    themeButton.title = state.isDark ? "切换到浅色主题" : "切换到深色主题";
    themeButton.setAttribute("aria-label", themeButton.title);

    clearButton.disabled = !input.value && !currentRoot;
  }

  function applyTheme() {
    HTML.applyTheme(root, state.isDark);

    if (currentRoot) {
      HTML.applyTheme(currentRoot, state.isDark);
    }
  }

  function getFormattedJson() {
    if (state.formattedJson === null) {
      state.formattedJson = JSON.stringify(state.data, null, 2);
    }

    return state.formattedJson;
  }

  function formatCount(value) {
    return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }

  function setStatus(text, type) {
    statusText.textContent = text;
    statusText.title = text;
    statusText.classList.toggle("is-error", type === "error");
    statusText.classList.toggle("is-ok", type === "ok");
  }
})();
