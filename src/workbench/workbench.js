(function () {
  "use strict";

  var input = document.getElementById("jsonInput");
  var mount = document.getElementById("viewerMount");
  var statusText = document.getElementById("statusText");
  var searchInput = document.getElementById("searchInput");
  var escapeButton = document.getElementById("escapeButton");
  var modeButton = document.getElementById("modeButton");
  var toggleCollapseButton = document.getElementById("toggleCollapseButton");
  var rawButton = document.getElementById("rawButton");
  var copyButton = document.getElementById("copyButton");
  var ESCAPE_SETTING_KEY = "jsonHelperWorkbenchResolveEscapes";
  var debounceTimer = 0;
  var currentRoot = null;
  var currentState = {
    rawJson: "",
    data: null,
    formattedJson: "",
    isRawMode: false,
    isCollapsed: false,
    isEditing: true,
    shouldResolveEscapes: readStoredBoolean(ESCAPE_SETTING_KEY)
  };

  escapeButton.addEventListener("click", function () {
    currentState.shouldResolveEscapes = !currentState.shouldResolveEscapes;
    writeStoredBoolean(ESCAPE_SETTING_KEY, currentState.shouldResolveEscapes);
    syncWorkbenchControls();
    setStatus(currentState.shouldResolveEscapes ? "转义解析已开启" : "转义解析已关闭", "ok");
  });

  modeButton.addEventListener("click", function () {
    if (currentState.isEditing) {
      renderFromInput();
      return;
    }

    showEditor();
  });

  copyButton.addEventListener("click", function () {
    copyText(currentState.formattedJson).then(function (copied) {
      if (copied) {
        setStatus("已复制 JSON", "ok");
        if (currentRoot) {
          showToast(currentRoot, "已复制 JSON");
        }
      }
    });
  });
  document.getElementById("clearButton").addEventListener("click", function () {
    input.value = "";
    searchInput.value = "";
    renderEmptyState();
    setStatus("等待输入");
    input.focus();
  });

  toggleCollapseButton.addEventListener("click", function () {
    if (!currentRoot) {
      return;
    }

    currentState.isCollapsed = !currentState.isCollapsed;
    setCollapsed(currentRoot, currentState.isCollapsed);
    syncWorkbenchControls();
  });

  rawButton.addEventListener("click", function () {
    if (!currentRoot) {
      return;
    }

    currentState.isRawMode = !currentState.isRawMode;
    syncViewMode();
    syncWorkbenchControls();
  });

  searchInput.addEventListener("input", function () {
    if (currentRoot) {
      filterTree(currentRoot, searchInput.value);
    }
  });

  input.addEventListener("input", function () {
    window.clearTimeout(debounceTimer);
    if (!input.value.trim()) {
      debounceTimer = window.setTimeout(function () {
        renderEmptyState();
        setStatus("等待输入");
      }, 120);
      return;
    }

    showEditor();
    setStatus("编辑中");
  });

  document.addEventListener("keydown", function (event) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      renderFromInput();
    }
  });

  renderEmptyState();
  renderClipboardJsonOnOpen();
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
      setStatus("已渲染 " + formatBytes(rawText.length), "ok");
    } catch (error) {
      showEditor();
      setStatus(error.message || "不是合法 JSON", "error");
    }
  }

  function prepareInputForRender(rawText) {
    return currentState.shouldResolveEscapes ? parseEscapedInput(rawText) : rawText;
  }

  function parseInputData(rawText) {
    return JSON.parse(prepareInputForRender(rawText));
  }

  function renderClipboardJsonOnOpen() {
    if (!navigator.clipboard || !navigator.clipboard.readText) {
      return;
    }

    navigator.clipboard.readText()
      .then(function (clipboardText) {
        var rawText = String(clipboardText || "").trim();
        if (!rawText || input.value.trim()) {
          return;
        }

        var data = parseInputData(rawText);
        input.value = rawText;
        renderJsonDocument(rawText, data);
        setStatus("已从剪切板渲染 " + formatBytes(rawText.length), "ok");
      })
      .catch(function () {
        // 无剪切板权限或剪切板不是 JSON 时，保持等待输入。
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

    var root = createElement("main", {
      className: "workbench-result jh-root is-dark"
    });
    var viewerShell = createElement("section", { className: "workbench-result-body" });
    var treeView = createElement("div", {
      className: "workbench-tree-view jh-tree-view",
      role: "tree",
      ariaLabel: "格式化 JSON"
    });
    var rawView = createElement("pre", {
      className: "workbench-raw-view jh-raw-view",
      text: currentState.formattedJson
    });

    rawView.hidden = !currentState.isRawMode;
    treeView.hidden = currentState.isRawMode;
    treeView.appendChild(renderValue(data, "", "", true));
    viewerShell.append(treeView, rawView);
    root.append(viewerShell, createToast());
    mount.appendChild(root);
    currentRoot = root;

    if (currentState.isCollapsed) {
      setCollapsed(root, true);
    }

    if (searchInput.value) {
      filterTree(root, searchInput.value);
    }

    syncWorkbenchControls();
  }

  function renderValue(value, key, path, isRoot) {
    if (value === null || typeof value !== "object") {
      return renderPrimitiveRow(value, key, path, isRoot);
    }

    var isArray = Array.isArray(value);
    var keys = isArray ? value.map(function (_, index) { return index; }) : Object.keys(value);
    var currentPath = path || "$";
    var node = createElement("div", {
      className: "jh-node",
      dataset: {
        path: currentPath,
        search: buildSearchText(key, currentPath, value)
      }
    });
    var row = createElement("div", { className: "jh-row jh-row-branch" });
    var toggle = createButton("", isArray ? "折叠数组" : "折叠对象");
    toggle.className = "jh-toggle";
    toggle.setAttribute("aria-label", isArray ? "折叠数组" : "折叠对象");

    if (keys.length === 0) {
      toggle.disabled = true;
      toggle.classList.add("is-empty");
    }

    row.appendChild(toggle);
    appendKey(row, key, isRoot);
    row.append(
      createElement("span", { className: "jh-brace", text: isArray ? "[" : "{" }),
      createElement("span", {
        className: "jh-count",
        text: isArray ? keys.length + " items" : keys.length + " keys"
      })
    );

    var children = createElement("div", { className: "jh-children" });
    keys.forEach(function (childKey) {
      var childValue = value[childKey];
      var childPath = createChildPath(currentPath, childKey, isArray);
      children.appendChild(renderValue(childValue, String(childKey), childPath, false));
    });

    var closeRow = createElement("div", { className: "jh-row jh-row-close" });
    closeRow.append(
      createElement("span", { className: "jh-close-spacer" }),
      createElement("span", { className: "jh-brace", text: isArray ? "]" : "}" })
    );

    toggle.addEventListener("click", function () {
      node.classList.toggle("is-collapsed");
    });

    node.append(row, children, closeRow);
    return node;
  }

  function renderPrimitiveRow(value, key, path, isRoot) {
    var currentPath = path || "$";
    var row = createElement("div", {
      className: "jh-row jh-row-leaf",
      dataset: {
        path: currentPath,
        search: buildSearchText(key, currentPath, value)
      }
    });

    row.appendChild(createElement("span", { className: "jh-leaf-spacer" }));
    appendKey(row, key, isRoot);
    row.appendChild(renderPrimitiveToken(value));

    return row;
  }

  function renderPrimitiveToken(value) {
    if (typeof value === "string") {
      return createElement("span", {
        className: "jh-token jh-token-string",
        text: formatDisplayString(value)
      });
    }

    if (typeof value === "number") {
      return createElement("span", {
        className: "jh-token jh-token-number",
        text: String(value)
      });
    }

    if (typeof value === "boolean") {
      return createElement("span", {
        className: "jh-token jh-token-boolean",
        text: String(value)
      });
    }

    return createElement("span", {
      className: "jh-token jh-token-null",
      text: "null"
    });
  }

  function formatDisplayString(value) {
    return "\"" + value.replace(/\\/g, "\\\\").replace(/"/g, "\\\"") + "\"";
  }

  function appendKey(row, key, isRoot) {
    if (isRoot) {
      row.appendChild(createElement("span", { className: "jh-root-label", text: "$" }));
      return;
    }

    row.append(
      createElement("span", { className: "jh-key", text: JSON.stringify(key) }),
      createElement("span", { className: "jh-colon", text: ": " })
    );
  }

  function parseEscapedInput(text) {
    var source = text.trim();
    if (!source) {
      throw new Error("请输入要解析的内容");
    }

    var parsed = parseEncodedJsonValue(source);
    if (parsed.ok) {
      return JSON.stringify(deepResolveEscapedStrings(parsed.value), null, 2);
    }

    var decoded = tryDecodeEscapedString(source);
    if (decoded.ok) {
      return decoded.value;
    }

    return source;
  }

  function parseEncodedJsonValue(text) {
    var candidates = [text.trim()];
    var unquoted = unwrapQuotedText(text);
    if (unquoted !== text) {
      candidates.push(unquoted);
      candidates.push(decodeLooseQuotedJsonText(unquoted));
    }

    [text, unquoted].forEach(function (candidate) {
      var decoded = tryDecodeEscapedString(candidate);
      if (decoded.ok) {
        candidates.push(decoded.value.trim());
      }
    });

    for (var index = 0; index < candidates.length; index += 1) {
      var parsed = parseJsonCascade(candidates[index]);
      if (parsed.ok) {
        return parsed;
      }
    }

    return { ok: false, value: null };
  }

  function parseJsonCascade(text) {
    var current = String(text || "").trim();

    for (var depth = 0; depth < 5; depth += 1) {
      var parsed = tryParseJson(current);
      if (!parsed.ok) {
        return { ok: false, value: null };
      }

      if (typeof parsed.value !== "string" || !shouldParseStringAgain(parsed.value)) {
        return parsed;
      }

      current = parsed.value.trim();
    }

    return { ok: false, value: null };
  }

  function shouldParseStringAgain(value) {
    var text = value.trim();
    return Boolean(text) && (
      isJsonStart(text[0]) ||
      text.indexOf("\\\"") !== -1 ||
      text.indexOf("\\{") !== -1 ||
      text.indexOf("\\[") !== -1
    );
  }

  function unwrapQuotedText(text) {
    var source = String(text || "").trim();
    if (source.length >= 2 && source[0] === "\"" && source[source.length - 1] === "\"") {
      return source.slice(1, -1);
    }

    return source;
  }

  function decodeLooseQuotedJsonText(text) {
    return String(text || "")
      .replace(/\\\\"/g, "\u0000")
      .replace(/\\"/g, "\"")
      .replace(/\u0000/g, "\\\"");
  }

  function deepResolveEscapedStrings(value) {
    if (Array.isArray(value)) {
      return value.map(deepResolveEscapedStrings);
    }

    if (value && typeof value === "object") {
      return Object.keys(value).reduce(function (next, key) {
        next[key] = deepResolveEscapedStrings(value[key]);
        return next;
      }, {});
    }

    if (typeof value === "string") {
      var direct = tryParseJson(value.trim());
      if (direct.ok) {
        return deepResolveEscapedStrings(direct.value);
      }

      if (/\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4})/.test(value)) {
        return decodeEscapedString(value);
      }
    }

    return value;
  }

  function tryParseJson(text) {
    var source = String(text || "").trim();
    if (!source) {
      return { ok: false, value: null };
    }

    var first = source[0];
    if (!isJsonStart(first) && source !== "true" && source !== "false" && source !== "null") {
      return { ok: false, value: null };
    }

    try {
      return { ok: true, value: JSON.parse(source) };
    } catch (error) {
      var normalized = escapeControlCharsInJsonStrings(source);
      if (normalized === source) {
        return { ok: false, value: null };
      }

      try {
        return { ok: true, value: JSON.parse(normalized) };
      } catch (normalizedError) {
        return { ok: false, value: null };
      }
    }
  }

  function escapeControlCharsInJsonStrings(text) {
    var result = "";
    var inString = false;
    var escaped = false;
    var changed = false;

    // 只修复字符串字面量内部的真实控制字符，保留 JSON 结构外的空白。
    for (var index = 0; index < text.length; index += 1) {
      var char = text[index];

      if (!inString) {
        result += char;
        if (char === "\"") {
          inString = true;
        }
        continue;
      }

      if (escaped) {
        result += char;
        escaped = false;
        continue;
      }

      if (char === "\\") {
        result += char;
        escaped = true;
        continue;
      }

      if (char === "\"") {
        result += char;
        inString = false;
        continue;
      }

      var replacement = getJsonControlCharEscape(char);
      if (replacement) {
        result += replacement;
        changed = true;
        continue;
      }

      result += char;
    }

    return changed ? result : text;
  }

  function getJsonControlCharEscape(char) {
    if (char === "\n") {
      return "\\n";
    }
    if (char === "\r") {
      return "\\r";
    }
    if (char === "\t") {
      return "\\t";
    }

    var code = char.charCodeAt(0);
    if (code >= 0 && code < 32) {
      return "\\u" + ("000" + code.toString(16)).slice(-4);
    }

    return "";
  }

  function decodeEscapedString(value) {
    // 利用 JSON 字符串解析规则处理转义，不使用 eval。
    var wrapped = "\"" + value
      .replace(/"/g, "\\\"")
      .replace(/\n/g, "\\n")
      .replace(/\r/g, "\\r")
      .replace(/\t/g, "\\t") + "\"";
    return JSON.parse(wrapped);
  }

  function tryDecodeEscapedString(value) {
    try {
      return { ok: true, value: decodeEscapedString(value) };
    } catch (error) {
      return { ok: false, value: "" };
    }
  }

  function isJsonStart(char) {
    return char === "{" ||
      char === "[" ||
      char === "\"" ||
      char === "-" ||
      (char >= "0" && char <= "9");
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

    escapeButton.classList.toggle("is-active", currentState.shouldResolveEscapes);
    escapeButton.setAttribute("aria-pressed", String(currentState.shouldResolveEscapes));
    modeButton.textContent = currentState.isEditing ? "渲染" : "编辑";
    modeButton.title = currentState.isEditing
      ? "渲染当前输入，快捷键 Command+Enter"
      : "返回编辑 JSON";
    toggleCollapseButton.textContent = currentState.isCollapsed ? "展开" : "折叠";
    toggleCollapseButton.title = currentState.isCollapsed ? "展开全部节点" : "折叠全部节点";
    rawButton.classList.toggle("is-active", hasVisibleResult && currentState.isRawMode);
  }

  function setCollapsed(root, shouldCollapse) {
    root.querySelectorAll(".jh-node").forEach(function (node) {
      if (node.querySelector(".jh-toggle:not(.is-empty)")) {
        node.classList.toggle("is-collapsed", shouldCollapse);
      }
    });
  }

  function filterTree(root, keyword) {
    var normalized = keyword.trim().toLowerCase();
    root.querySelectorAll(".jh-match").forEach(function (node) {
      node.classList.remove("jh-match");
    });

    if (!normalized) {
      return;
    }

    root.querySelectorAll("[data-search]").forEach(function (node) {
      var matched = (node.dataset.search || "").toLowerCase().indexOf(normalized) !== -1;
      node.classList.toggle("jh-match", matched);
      if (matched) {
        var parent = node.parentElement;
        while (parent && parent !== root) {
          parent.classList.remove("is-collapsed");
          parent = parent.parentElement;
        }
      }
    });
  }

  function buildSearchText(key, path, value) {
    var text = [key || "", path || "$"];
    if (value === null || typeof value !== "object") {
      text.push(String(value));
    }
    return text.join(" ");
  }

  function createChildPath(parentPath, childKey, parentIsArray) {
    if (parentIsArray) {
      return parentPath + "[" + childKey + "]";
    }

    return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(childKey)
      ? parentPath + "." + childKey
      : parentPath + "[" + JSON.stringify(childKey) + "]";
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

  function formatBytes(bytes) {
    if (bytes < 1024) {
      return bytes + " B";
    }
    if (bytes < 1024 * 1024) {
      return (bytes / 1024).toFixed(1) + " KB";
    }
    return (bytes / 1024 / 1024).toFixed(2) + " MB";
  }

  function setStatus(text, type) {
    statusText.textContent = text;
    statusText.classList.toggle("is-error", type === "error");
    statusText.classList.toggle("is-ok", type === "ok");
  }

  function copyText(text) {
    if (!text) {
      setStatus("没有可复制的内容", "error");
      return Promise.resolve(false);
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () {
        return fallbackCopy(text);
      }).then(function () {
        return true;
      });
    }

    return fallbackCopy(text).then(function () {
      return true;
    });
  }

  function fallbackCopy(text) {
    var textarea = createElement("textarea", { className: "jh-copy-buffer", value: text });
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
    return Promise.resolve();
  }

  function createToast() {
    return createElement("div", {
      className: "jh-toast",
      role: "status",
      ariaLive: "polite"
    });
  }

  function showToast(root, message) {
    var toast = root.querySelector(".jh-toast");
    toast.textContent = message;
    toast.classList.add("is-visible");
    window.setTimeout(function () {
      toast.classList.remove("is-visible");
    }, 1600);
  }

  function createButton(text, title) {
    return createElement("button", {
      className: "jh-button",
      type: "button",
      title: title || text,
      text: text
    });
  }

  function createElement(tagName, options) {
    var element = document.createElement(tagName);
    options = options || {};

    Object.keys(options).forEach(function (key) {
      var value = options[key];
      if (key === "className") {
        element.className = value;
      } else if (key === "text") {
        element.textContent = value;
      } else if (key === "dataset") {
        Object.keys(value).forEach(function (dataKey) {
          element.dataset[dataKey] = value[dataKey];
        });
      } else if (key === "ariaLabel") {
        element.setAttribute("aria-label", value);
      } else if (key in element) {
        element[key] = value;
      } else {
        element.setAttribute(key, value);
      }
    });

    return element;
  }
})();
