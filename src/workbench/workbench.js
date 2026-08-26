(() => {
  var HTML = window.JSONHelper;

  var input = document.getElementById("jsonInput");
  var mount = document.getElementById("viewerMount");
  var statusText = document.getElementById("statusText");
  var searchInput = document.getElementById("searchInput");
  var escapeButton = document.getElementById("escapeButton");
  var modeButton = document.getElementById("modeButton");
  var toggleCollapseButton = document.getElementById("toggleCollapseButton");
  var rawButton = document.getElementById("rawButton");
  var copyButton = document.getElementById("copyButton");
  var themeButton = document.getElementById("themeButton");
  var workbenchRoot = document.querySelector(".workbench-root");
  var ESCAPE_SETTING_KEY = "jsonHelperResolveEscapes";
  var PENDING_JSON_KEY = "jsonHelperPending";
  var debounceTimer = 0;
  var currentRoot = null;
  var currentState = {
    rawJson: "",
    data: null,
    formattedJson: "",
    isRawMode: false,
    isCollapsed: false,
    isEditing: true,
    isDark: HTML.readStoredTheme() !== "light",
    shouldResolveEscapes: readStoredBoolean(ESCAPE_SETTING_KEY),
  };

  applyWorkbenchTheme();
  HTML.loadStoredTheme((theme) => {
    currentState.isDark = theme !== "light";
    applyWorkbenchTheme();
  });

  escapeButton.addEventListener("click", () => {
    currentState.shouldResolveEscapes = !currentState.shouldResolveEscapes;
    writeStoredBoolean(ESCAPE_SETTING_KEY, currentState.shouldResolveEscapes);
    syncWorkbenchControls();
    setStatus(
      currentState.shouldResolveEscapes ? "转义解析已开启" : "转义解析已关闭",
      "ok",
    );
  });

  modeButton.addEventListener("click", () => {
    if (currentState.isEditing) {
      renderFromInput();
      return;
    }

    showEditor();
  });

  copyButton.addEventListener("click", () => {
    var text = currentState.isRawMode
      ? currentState.rawJson
      : currentState.formattedJson;
    var message = currentState.isRawMode ? "已复制原文" : "已复制 JSON";
    HTML.copyText(text).then((copied) => {
      if (copied) {
        setStatus(message, "ok");
        if (currentRoot) {
          HTML.showToast(currentRoot, message);
        }
      }
    });
  });

  themeButton.addEventListener("click", () => {
    currentState.isDark = !currentState.isDark;
    applyWorkbenchTheme();
    HTML.writeStoredTheme(currentState.isDark ? "dark" : "light");
  });

  document.getElementById("clearButton").addEventListener("click", () => {
    input.value = "";
    searchInput.value = "";
    renderEmptyState();
    setStatus("等待输入");
    input.focus();
  });

  toggleCollapseButton.addEventListener("click", () => {
    if (!currentRoot) {
      return;
    }

    currentState.isCollapsed = !currentState.isCollapsed;
    HTML.setCollapsed(currentRoot, currentState.isCollapsed);
    syncWorkbenchControls();
  });

  rawButton.addEventListener("click", () => {
    if (!currentRoot) {
      return;
    }

    currentState.isRawMode = !currentState.isRawMode;
    syncViewMode();
    syncWorkbenchControls();
  });

  searchInput.addEventListener("input", () => {
    if (currentRoot) {
      HTML.filterTree(currentRoot, searchInput.value);
    }
  });

  input.addEventListener("input", () => {
    window.clearTimeout(debounceTimer);
    if (!input.value.trim()) {
      debounceTimer = window.setTimeout(() => {
        renderEmptyState();
        setStatus("等待输入");
      }, 120);
      return;
    }

    showEditor();
    setStatus("编辑中");
  });

  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      renderFromInput();
    }
  });

  renderEmptyState();
  loadInitialJson();
  input.focus();

  function renderFromInput() {
    var rawText = input.value.trim();
    if (!rawText) {
      renderEmptyState();
      setStatus("等待输入");
      return;
    }

    try {
      var data = parseInputData(rawText);
      renderJsonDocument(rawText, data);
      setStatus("已渲染 " + HTML.formatBytes(rawText.length), "ok");
    } catch (error) {
      showEditor();
      setStatus(error.message || "不是合法 JSON", "error");
    }
  }

  function prepareInputForRender(rawText) {
    return currentState.shouldResolveEscapes
      ? HTML.parseEscapedInput(rawText)
      : rawText;
  }

  function parseInputData(rawText) {
    // 约定:解析失败时抛出,由调用方(renderFromInput / loadInitialJson)try/catch。
    // pi-lens-ignore: unchecked-throwing-call-js
    return JSON.parse(prepareInputForRender(rawText));
  }

  function loadInitialJson() {
    if (window.parent !== window) {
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
      if (!event.data || event.data.type !== "json-helper-init") {
        return;
      }

      renderImportedJson(
        event.data.text,
        event.data.sourceUrl ? "已从当前页面渲染 " : "已渲染 ",
      );
    });
    window.parent.postMessage({ type: "json-helper-ready" }, "*");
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
          if (chrome.runtime && chrome.runtime.lastError) {
            resolve(pending || null);
            return;
          }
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
      renderJsonDocument(text, data);
      setStatus(statusPrefix + HTML.formatBytes(text.length), "ok");
      return true;
    } catch (error) {
      showEditor();
      setStatus(error.message || "不是合法 JSON", "error");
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
    currentState.rawJson = "";
    currentState.data = null;
    currentState.formattedJson = "";
    currentState.isRawMode = false;
    currentState.isCollapsed = false;
    currentState.isEditing = true;
    input.hidden = false;
    syncWorkbenchControls();
  }

  function renderJsonDocument(rawJson, data) {
    mount.textContent = "";
    mount.hidden = false;
    input.hidden = true;

    currentState.rawJson = rawJson;
    currentState.data = data;
    currentState.formattedJson = JSON.stringify(data, null, 2);
    currentState.isEditing = false;

    var root = HTML.createElement("main", {
      className: "workbench-result jh-root",
    });
    HTML.applyTheme(root, currentState.isDark);
    var viewerShell = HTML.createElement("section", {
      className: "workbench-result-body",
    });
    var treeView = HTML.createElement("div", {
      className: "workbench-tree-view jh-tree-view",
      role: "tree",
      ariaLabel: "格式化 JSON",
    });
    var rawView = HTML.createElement("pre", {
      className: "workbench-raw-view jh-raw-view",
      text: currentState.rawJson,
    });

    rawView.hidden = !currentState.isRawMode;
    treeView.hidden = currentState.isRawMode;
    treeView.appendChild(
      HTML.renderValue(data, "", "", true, { enableInlineDecode: true }),
    );
    viewerShell.append(treeView, rawView);
    root.append(viewerShell, HTML.createToast());
    mount.appendChild(root);
    currentRoot = root;

    if (currentState.isCollapsed) {
      HTML.setCollapsed(root, true);
    }

    if (searchInput.value) {
      HTML.filterTree(root, searchInput.value);
    }

    syncWorkbenchControls();
  }

  function showEditor() {
    currentState.isEditing = true;
    input.hidden = false;
    mount.hidden = true;
    syncWorkbenchControls();
    input.focus();
  }

  function syncViewMode() {
    if (!currentRoot) {
      return;
    }

    var treeView = currentRoot.querySelector(".jh-tree-view");
    var rawView = currentRoot.querySelector(".jh-raw-view");
    if (treeView && rawView) {
      treeView.hidden = currentState.isRawMode;
      rawView.hidden = !currentState.isRawMode;
    }
  }

  function syncWorkbenchControls() {
    var hasRenderedJson = Boolean(currentRoot && currentState.formattedJson);
    var hasVisibleResult = hasRenderedJson && !currentState.isEditing;

    searchInput.disabled = !hasVisibleResult;
    toggleCollapseButton.disabled = !hasVisibleResult;
    rawButton.disabled = !hasVisibleResult;
    copyButton.disabled = !hasVisibleResult;

    escapeButton.classList.toggle(
      "is-active",
      currentState.shouldResolveEscapes,
    );
    escapeButton.setAttribute(
      "aria-pressed",
      String(currentState.shouldResolveEscapes),
    );
    modeButton.textContent = currentState.isEditing ? "渲染" : "编辑";
    modeButton.title = currentState.isEditing
      ? "渲染当前输入,快捷键 Command+Enter"
      : "返回编辑 JSON";
    toggleCollapseButton.textContent = currentState.isCollapsed
      ? "展开"
      : "折叠";
    toggleCollapseButton.title = currentState.isCollapsed
      ? "展开全部节点"
      : "折叠全部节点";
    rawButton.classList.toggle(
      "is-active",
      hasVisibleResult && currentState.isRawMode,
    );
  }

  function readStoredBoolean(key) {
    try {
      return window.localStorage.getItem(key) === "true";
    } catch (error) {
      return false;
    }
  }

  function writeStoredBoolean(key, value) {
    try {
      window.localStorage.setItem(key, String(value));
    } catch (error) {
      // 存储不可用时仍保持当前页面内的开关状态。
    }
  }

  function applyWorkbenchTheme() {
    HTML.applyTheme(workbenchRoot, currentState.isDark);
    if (currentRoot) {
      HTML.applyTheme(currentRoot, currentState.isDark);
    }
  }

  function setStatus(text, type) {
    statusText.textContent = text;
    statusText.classList.toggle("is-error", type === "error");
    statusText.classList.toggle("is-ok", type === "ok");
  }
})();
