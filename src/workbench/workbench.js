(function () {
  "use strict";

  var input = document.getElementById("jsonInput");
  var mount = document.getElementById("viewerMount");
  var statusText = document.getElementById("statusText");
  var debounceTimer = 0;
  var lastRenderedText = "";

  var sampleJson = JSON.stringify({
    code: 0,
    message: "ok",
    data: {
      user: {
        id: 1001,
        name: "Tom",
        bio: "\\u4f60\\u597d\\nJSON Helper",
        payload: "{\"role\":\"admin\",\"enabled\":true}"
      },
      items: [
        { id: 1, title: "alpha", active: true },
        { id: 2, title: "beta", active: false }
      ],
      empty: null
    }
  }, null, 2);

  document.getElementById("renderButton").addEventListener("click", renderFromInput);
  document.getElementById("formatButton").addEventListener("click", formatInput);
  document.getElementById("minifyButton").addEventListener("click", minifyInput);
  document.getElementById("escapeButton").addEventListener("click", resolveEscapedInput);
  document.getElementById("copyInputButton").addEventListener("click", function () {
    copyText(input.value).then(function (copied) {
      if (copied) {
        setStatus("已复制左侧内容", "ok");
      }
    });
  });
  document.getElementById("clearButton").addEventListener("click", function () {
    input.value = "";
    lastRenderedText = "";
    renderEmptyState();
    setStatus("等待输入");
    input.focus();
  });
  document.getElementById("sampleButton").addEventListener("click", function () {
    input.value = sampleJson;
    renderFromInput();
  });

  input.addEventListener("input", function () {
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(function () {
      if (input.value.trim()) {
        renderFromInput({ silentError: true });
      } else {
        renderEmptyState();
        setStatus("等待输入");
      }
    }, 360);
  });

  renderEmptyState();
  input.focus();

  function renderFromInput(options) {
    var rawText = input.value.trim();
    if (!rawText) {
      renderEmptyState();
      setStatus("等待输入");
      return;
    }

    try {
      var data = JSON.parse(rawText);
      lastRenderedText = rawText;
      renderJsonDocument(rawText, data);
      setStatus("已渲染 " + formatBytes(rawText.length), "ok");
    } catch (error) {
      if (!options || !options.silentError) {
        renderError(error, rawText);
      }
      setStatus(error.message || "不是合法 JSON", "error");
    }
  }

  function formatInput() {
    try {
      input.value = JSON.stringify(JSON.parse(input.value.trim()), null, 2);
      renderFromInput();
    } catch (error) {
      renderError(error, input.value);
      setStatus(error.message || "不是合法 JSON", "error");
    }
  }

  function minifyInput() {
    try {
      input.value = JSON.stringify(JSON.parse(input.value.trim()));
      renderFromInput();
    } catch (error) {
      renderError(error, input.value);
      setStatus(error.message || "不是合法 JSON", "error");
    }
  }

  function resolveEscapedInput() {
    try {
      input.value = parseEscapedInput(input.value);
      renderFromInput();
      setStatus("已解析转义内容", "ok");
    } catch (error) {
      renderError(error, input.value);
      setStatus(error.message || "解析失败", "error");
    }
  }

  function renderEmptyState() {
    mount.textContent = "";
    var root = createElement("section", { className: "workbench-empty" });
    var panel = createElement("div", { className: "workbench-empty-panel" });
    panel.append(
      createElement("p", { className: "empty-kicker", text: "JSON Helper" }),
      createElement("h2", { text: "左边输入，右边渲染" }),
      createElement("p", {
        text: "粘贴 JSON 后会自动尝试渲染。转义字符串和字符串内嵌 JSON 可以用左侧按钮解析。"
      })
    );

    var actions = createElement("div", { className: "workbench-empty-actions" });
    var sampleButton = createButton("填入示例", "填入示例 JSON");
    sampleButton.addEventListener("click", function () {
      input.value = sampleJson;
      renderFromInput();
    });
    actions.appendChild(sampleButton);
    panel.appendChild(actions);
    root.appendChild(panel);
    mount.appendChild(root);
  }

  function renderError(error, rawText) {
    mount.textContent = "";
    var root = createElement("main", { className: "jh-root is-dark jh-gate" });
    var panel = createElement("section", { className: "jh-gate-panel" });
    panel.append(
      createElement("p", { className: "jh-kicker", text: "JSON Helper" }),
      createElement("h1", { text: "解析失败" }),
      createElement("p", {
        className: "jh-gate-copy",
        text: error && error.message ? error.message : "当前内容不是合法 JSON。"
      }),
      createElement("pre", {
        className: "jh-error-raw",
        text: String(rawText || "").slice(0, 2000)
      })
    );
    root.appendChild(panel);
    mount.appendChild(root);
  }

  function renderJsonDocument(rawJson, data) {
    mount.textContent = "";

    var state = {
      rawJson: rawJson,
      data: data,
      formattedJson: JSON.stringify(data, null, 2),
      isRawMode: false,
      isDark: true
    };

    var root = createElement("main", { className: "workbench-result jh-root is-dark" });
    var toolbar = createResultToolbar(state, root);
    var viewerShell = createElement("section", { className: "workbench-result-body" });
    var treeView = createElement("div", {
      className: "workbench-tree-view jh-tree-view",
      role: "tree",
      ariaLabel: "格式化 JSON"
    });
    var rawView = createElement("pre", {
      className: "workbench-raw-view jh-raw-view",
      text: state.formattedJson
    });

    rawView.hidden = true;
    treeView.appendChild(renderValue(data, "", "", true));
    viewerShell.append(treeView, rawView);
    root.append(toolbar, viewerShell, createToast());
    mount.appendChild(root);
  }

  function createResultToolbar(state, root) {
    var toolbar = createElement("header", { className: "result-toolbar" });
    var meta = createElement("div", { className: "result-toolbar-meta" });
    var copy = createElement("div", { className: "result-toolbar-copy" });
    copy.append(
      createElement("strong", { text: "渲染结果" }),
      createElement("span", { text: formatBytes(state.rawJson.length) })
    );
    meta.append(
      createElement("span", { className: "result-toolbar-mark", text: "{}" }),
      copy
    );

    var search = createElement("input", {
      className: "result-search",
      type: "search",
      placeholder: "搜索 key / value / path",
      ariaLabel: "搜索 JSON 内容"
    });

    var expandButton = createToolButton("展开", "展开全部节点");
    var collapseButton = createToolButton("折叠", "折叠全部节点");
    var rawButton = createToolButton("Raw", "切换原始 JSON 文本");
    var copyButton = createToolButton("复制", "复制当前 JSON");
    var themeButton = createToolButton("主题", "切换深色和浅色主题");

    expandButton.addEventListener("click", function () {
      setCollapsed(root, false);
    });

    collapseButton.addEventListener("click", function () {
      setCollapsed(root, true);
    });

    rawButton.addEventListener("click", function () {
      state.isRawMode = !state.isRawMode;
      root.querySelector(".jh-tree-view").hidden = state.isRawMode;
      root.querySelector(".jh-raw-view").hidden = !state.isRawMode;
      rawButton.classList.toggle("is-active", state.isRawMode);
    });

    copyButton.addEventListener("click", function () {
      copyText(state.formattedJson).then(function (copied) {
        if (copied) {
          showToast(root, "已复制 JSON");
        }
      });
    });

    themeButton.addEventListener("click", function () {
      state.isDark = !state.isDark;
      root.classList.toggle("is-dark", state.isDark);
      root.classList.toggle("is-light", !state.isDark);
    });

    search.addEventListener("input", function () {
      filterTree(root, search.value);
    });

    var actions = createElement("nav", { className: "result-toolbar-actions", ariaLabel: "JSON 操作" });
    actions.append(expandButton, collapseButton, rawButton, copyButton, themeButton);
    toolbar.append(meta, search, actions);
    return toolbar;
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

    if (typeof value === "string") {
      var analysis = analyzeStringValue(value);
      if (analysis.hasResult) {
        var decodeButton = createButton("解析", "解析这个字符串中的转义内容或嵌套 JSON");
        decodeButton.className = "jh-button jh-inline-action";
        row.appendChild(decodeButton);
        decodeButton.addEventListener("click", function () {
          toggleDecodedPanel(row, analysis, currentPath);
        });
      }
    }

    return row;
  }

  function renderPrimitiveToken(value) {
    if (typeof value === "string") {
      return createElement("span", {
        className: "jh-token jh-token-string",
        text: JSON.stringify(value)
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

  function analyzeStringValue(value) {
    var result = {
      hasResult: false,
      hasDirectJson: false,
      directJson: null,
      decodedText: "",
      hasDecodedJson: false,
      decodedJson: null
    };

    var trimmed = value.trim();
    if (looksLikeJson(trimmed)) {
      try {
        result.directJson = JSON.parse(trimmed);
        result.hasDirectJson = true;
        result.hasResult = true;
      } catch (error) {
        // 字符串像 JSON 但不合法时，继续尝试普通转义解析。
      }
    }

    if (/\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4})/.test(value)) {
      try {
        var decoded = decodeEscapedString(value);
        if (decoded !== value) {
          result.decodedText = decoded;
          result.hasResult = true;

          var decodedTrimmed = decoded.trim();
          if (looksLikeJson(decodedTrimmed)) {
            result.decodedJson = JSON.parse(decodedTrimmed);
            result.hasDecodedJson = true;
          }
        }
      } catch (error) {
        // 非标准转义保留原值，不强行猜测。
      }
    }

    return result;
  }

  function toggleDecodedPanel(row, analysis, path) {
    var next = row.nextElementSibling;
    if (next && next.classList.contains("jh-decoded-panel")) {
      next.remove();
      return;
    }

    var panel = createElement("div", { className: "jh-decoded-panel" });
    panel.appendChild(
      createElement("div", {
        className: "jh-decoded-title",
        text: "解析结果 · " + path
      })
    );

    if (analysis.hasDirectJson) {
      panel.appendChild(renderDecodedJson("字符串内嵌 JSON", analysis.directJson));
    }

    if (analysis.hasDecodedJson) {
      panel.appendChild(renderDecodedJson("转义后 JSON", analysis.decodedJson));
    } else if (analysis.decodedText) {
      panel.appendChild(
        createElement("pre", {
          className: "jh-decoded-text",
          text: analysis.decodedText
        })
      );
    }

    row.insertAdjacentElement("afterend", panel);
  }

  function renderDecodedJson(title, value) {
    var wrapper = createElement("div", { className: "jh-decoded-json" });
    wrapper.appendChild(createElement("div", { className: "jh-decoded-label", text: title }));
    wrapper.appendChild(renderValue(value, "", "$", true));
    return wrapper;
  }

  function parseEscapedInput(text) {
    var source = text.trim();
    if (!source) {
      throw new Error("请输入要解析的内容");
    }

    var parsed = tryParseJson(source);
    if (parsed.ok && typeof parsed.value === "string") {
      return stringifyResolvedString(parsed.value);
    }

    if (parsed.ok) {
      return JSON.stringify(deepResolveEscapedStrings(parsed.value), null, 2);
    }

    return stringifyResolvedString(source);
  }

  function stringifyResolvedString(value) {
    var direct = tryParseJson(value.trim());
    if (direct.ok) {
      return JSON.stringify(direct.value, null, 2);
    }

    var decoded = decodeEscapedString(value);
    var decodedJson = tryParseJson(decoded.trim());
    if (decodedJson.ok) {
      return JSON.stringify(decodedJson.value, null, 2);
    }

    return decoded;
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
    if (!text) {
      return { ok: false, value: null };
    }

    var first = text[0];
    var mayBeJson =
      first === "{" ||
      first === "[" ||
      first === "\"" ||
      first === "-" ||
      (first >= "0" && first <= "9") ||
      text === "true" ||
      text === "false" ||
      text === "null";

    if (!mayBeJson) {
      return { ok: false, value: null };
    }

    try {
      return { ok: true, value: JSON.parse(text) };
    } catch (error) {
      return { ok: false, value: null };
    }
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

  function looksLikeJson(text) {
    if (!text || text.length < 2) {
      return false;
    }

    var first = text[0];
    var last = text[text.length - 1];
    return (first === "{" && last === "}") || (first === "[" && last === "]");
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

  function createToolButton(text, title) {
    return createElement("button", {
      className: "result-tool-button",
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
