(function () {
  "use strict";

  var ROOT_ID = "json-helper-root";
  var MAX_AUTO_RENDER_BYTES = 2 * 1024 * 1024;

  if (window.top !== window.self || document.getElementById(ROOT_ID)) {
    return;
  }

  renderIfCurrentPageIsJson(0);

  function renderIfCurrentPageIsJson(retryCount) {
    if (document.getElementById(ROOT_ID)) {
      return;
    }

    var pageText = readPlainPageText();
    if (!pageText) {
      if (retryCount < 5) {
        window.setTimeout(function () {
          renderIfCurrentPageIsJson(retryCount + 1);
        }, 120);
      }
      return;
    }

    var rawJson = pageText.trim();
    if (!looksLikeJson(rawJson)) {
      return;
    }

    if (rawJson.length > MAX_AUTO_RENDER_BYTES) {
      replacePageWithLargeFileGate(rawJson);
      return;
    }

    try {
      renderJsonDocument(rawJson, JSON.parse(rawJson));
    } catch (error) {
      // 普通页面中也可能出现类似 JSON 的文本，解析失败时保持原页面不变。
    }
  }

  function readPlainPageText() {
    if (!document.body) {
      return "";
    }

    var helperSource = document.getElementById("json-helper-source");
    if (helperSource) {
      return String(helperSource.innerText || helperSource.textContent || "").trim();
    }

    var contentType = String(document.contentType || "").toLowerCase();
    var isJsonResponse = contentType.indexOf("json") !== -1;
    var text = "";

    if (isJsonResponse) {
      text = readSinglePlainTextContainer() || document.body.innerText || document.body.textContent || "";
      return extractJsonFromText(text);
    }

    text = readSinglePlainTextContainer();
    if (text) {
      text = String(text || "").trim();
      return looksLikeJson(text) ? text : "";
    }

    text = readSparsePlainJsonDocument();
    return extractJsonFromText(text);
  }

  function readSparsePlainJsonDocument() {
    var children = Array.prototype.filter.call(document.body.children, function (child) {
      return !child.hidden && child.tagName !== "SCRIPT" && child.tagName !== "STYLE";
    });

    if (children.length > 3) {
      return "";
    }

    var text = String(document.body.innerText || document.body.textContent || "").trim();
    var firstObject = text.indexOf("{");
    var firstArray = text.indexOf("[");
    var firstJsonIndex = firstObject === -1 ? firstArray : firstArray === -1 ? firstObject : Math.min(firstObject, firstArray);

    if (firstJsonIndex === -1 || firstJsonIndex > 80) {
      return "";
    }

    return text;
  }

  function extractJsonFromText(text) {
    text = String(text || "").trim();
    if (looksLikeJson(text)) {
      return text;
    }

    for (var index = 0; index < text.length; index += 1) {
      if (text[index] === "{" || text[index] === "[") {
        var candidate = readBalancedJson(text, index);
        if (candidate) {
          return candidate;
        }
      }
    }

    return "";
  }

  function readBalancedJson(text, startIndex) {
    var opener = text[startIndex];
    var stack = [opener];
    var inString = false;
    var escaped = false;
    var pairs = {
      "{": "}",
      "[": "]"
    };

    for (var index = startIndex + 1; index < text.length; index += 1) {
      var char = text[index];

      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (char === "\\") {
          escaped = true;
        } else if (char === "\"") {
          inString = false;
        }
        continue;
      }

      if (char === "\"") {
        inString = true;
      } else if (char === "{" || char === "[") {
        stack.push(char);
      } else if (char === "}" || char === "]") {
        var expectedCloser = pairs[stack.pop()];
        if (char !== expectedCloser) {
          return "";
        }

        if (stack.length === 0) {
          return text.slice(startIndex, index + 1).trim();
        }
      }
    }

    return "";
  }

  function readSinglePlainTextContainer() {
    var children = Array.prototype.filter.call(document.body.children, function (child) {
      return !child.hidden && child.tagName !== "SCRIPT" && child.tagName !== "STYLE";
    });

    if (children.length === 0) {
      return document.body.textContent || "";
    }

    if (children.length === 1 && children[0].tagName === "PRE") {
      return children[0].innerText || children[0].textContent || "";
    }

    return "";
  }

  function looksLikeJson(text) {
    if (!text || text.length < 2) {
      return false;
    }

    var first = text[0];
    var last = text[text.length - 1];
    return (first === "{" && last === "}") || (first === "[" && last === "]");
  }

  function replacePageWithLargeFileGate(rawJson) {
    if (document.getElementById(ROOT_ID)) {
      return;
    }

    document.documentElement.classList.add("json-helper-active");
    document.body.textContent = "";

    var root = createElement("main", {
      id: ROOT_ID,
      className: "jh-root jh-gate"
    });

    var panel = createElement("section", { className: "jh-gate-panel" });
    panel.appendChild(createElement("p", { className: "jh-kicker", text: "JSON Helper" }));
    panel.appendChild(
      createElement("h1", {
        text: "这个 JSON 比较大"
      })
    );
    panel.appendChild(
      createElement("p", {
        className: "jh-gate-copy",
        text:
          "检测到当前页面像是 JSON，但体积超过 2MB。为避免浏览器卡死，先暂停自动渲染。"
      })
    );

    var actions = createElement("div", { className: "jh-gate-actions" });
    var renderButton = createButton("格式化查看", "现在解析并渲染 JSON");
    var rawButton = createButton("保留原文", "显示浏览器原始文本");
    actions.append(renderButton, rawButton);
    panel.appendChild(actions);
    root.appendChild(panel);
    document.body.appendChild(root);

    renderButton.addEventListener("click", function () {
      try {
        renderJsonDocument(rawJson, JSON.parse(rawJson));
      } catch (error) {
        showParseError(root, error, rawJson);
      }
    });

    rawButton.addEventListener("click", function () {
      document.documentElement.classList.remove("json-helper-active");
      document.body.textContent = rawJson;
    });
  }

  function renderJsonDocument(rawJson, data) {
    if (document.getElementById(ROOT_ID)) {
      return;
    }

    document.documentElement.classList.add("json-helper-active");
    document.body.textContent = "";

    var state = {
      rawJson: rawJson,
      data: data,
      formattedJson: JSON.stringify(data, null, 2),
      isRawMode: false,
      isDark: true
    };

    var root = createElement("main", {
      id: ROOT_ID,
      className: "jh-root is-dark"
    });

    var toolbar = createToolbar(state, root);
    var viewerShell = createElement("section", { className: "jh-viewer-shell" });
    var treeView = createElement("div", {
      className: "jh-tree-view",
      role: "tree",
      ariaLabel: "格式化 JSON"
    });
    var rawView = createElement("pre", {
      className: "jh-raw-view",
      text: state.formattedJson
    });

    rawView.hidden = true;
    treeView.appendChild(renderValue(data, "", "", true));
    viewerShell.append(treeView, rawView);
    root.append(toolbar, viewerShell, createToast());
    document.body.appendChild(root);
  }

  function createToolbar(state, root) {
    var toolbar = createElement("header", { className: "jh-toolbar" });
    var brand = createElement("div", { className: "jh-brand" });
    brand.append(
      createElement("span", { className: "jh-brand-mark", text: "{}" }),
      createElement("strong", { text: "JSON Helper" }),
      createElement("span", { className: "jh-size", text: formatBytes(state.rawJson.length) })
    );

    var search = createElement("input", {
      className: "jh-search",
      type: "search",
      placeholder: "搜索 key / value / path",
      ariaLabel: "搜索 JSON 内容"
    });

    var expandButton = createButton("展开", "展开全部节点");
    var collapseButton = createButton("折叠", "折叠全部节点");
    var rawButton = createButton("Raw", "切换原始 JSON 文本");
    var copyButton = createButton("复制", "复制当前 JSON");
    var themeButton = createButton("主题", "切换深色和浅色主题");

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
      copyText(state.isRawMode ? state.formattedJson : state.formattedJson).then(function () {
        showToast(root, "已复制 JSON");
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

    var actions = createElement("nav", { className: "jh-actions", ariaLabel: "JSON 操作" });
    actions.append(search, expandButton, collapseButton, rawButton, copyButton, themeButton);
    toolbar.append(brand, actions);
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
    var row = createElement("div", {
      className: "jh-row jh-row-leaf",
      dataset: {
        path: path || "$",
        search: buildSearchText(key, path, value)
      }
    });

    row.appendChild(createElement("span", { className: "jh-leaf-spacer" }));
    appendKey(row, key, isRoot);
    row.appendChild(renderPrimitiveToken(value));

    if (typeof value === "string") {
      var analysis = analyzeStringValue(value);
      if (analysis.hasResult) {
        var decodeButton = createButton("解析", "解析这个字符串中的转义内容或嵌套 JSON");
        decodeButton.className = "jh-inline-action";
        row.appendChild(decodeButton);
        decodeButton.addEventListener("click", function () {
          toggleDecodedPanel(row, analysis, path || "$");
        });
      }
    }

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

  function decodeEscapedString(value) {
    // 只把输入当成 JSON 字符串字面量来解析，不执行任何代码。
    var wrapped = '"' + value
      .replace(/"/g, '\\"')
      .replace(/\n/g, "\\n")
      .replace(/\r/g, "\\r")
      .replace(/\t/g, "\\t") + '"';
    return JSON.parse(wrapped);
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
      root.querySelectorAll(".jh-hidden-by-search").forEach(function (node) {
        node.classList.remove("jh-hidden-by-search");
      });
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

  function formatBytes(bytes) {
    if (bytes < 1024) {
      return bytes + " B";
    }
    if (bytes < 1024 * 1024) {
      return (bytes / 1024).toFixed(1) + " KB";
    }
    return (bytes / 1024 / 1024).toFixed(2) + " MB";
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).catch(function () {
        return fallbackCopy(text);
      });
    }

    return fallbackCopy(text);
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

  function showParseError(root, error, rawJson) {
    root.textContent = "";
    var panel = createElement("section", { className: "jh-gate-panel" });
    panel.append(
      createElement("p", { className: "jh-kicker", text: "JSON Helper" }),
      createElement("h1", { text: "解析失败" }),
      createElement("p", {
        className: "jh-gate-copy",
        text: error && error.message ? error.message : "当前内容不是合法 JSON。"
      }),
      createElement("pre", { className: "jh-error-raw", text: rawJson.slice(0, 2000) })
    );
    root.appendChild(panel);
  }

  function createButton(text, title) {
    var button = createElement("button", {
      className: "jh-button",
      type: "button",
      title: title || text,
      text: text
    });
    return button;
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
