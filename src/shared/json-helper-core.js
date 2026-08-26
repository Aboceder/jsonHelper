/**
 * JSON Helper 共享核心库
 *
 * 被 JSON Helper 页面复用:
 *  - src/workbench/workbench.html (扩展页面,<script> 引入)
 *
 * 设计约束:
 *  - 不引入第三方依赖,保持静态插件结构。
 *  - 所有 JSON 解析都走 JSON.parse,不使用 eval。
 *  - 渲染一律用 textContent,绝不把响应内容当 HTML 执行。
 *  - 通过全局命名空间 window.JSONHelper 暴露,内容脚本与扩展页处于隔离世界,
 *    不会污染真实页面全局。
 */
(() => {
  function createElement(tagName, options) {
    var element = document.createElement(tagName);
    options = options || {};

    Object.keys(options).forEach((key) => {
      var value = options[key];
      if (key === "className") {
        element.className = value;
      } else if (key === "text") {
        element.textContent = value;
      } else if (key === "dataset") {
        Object.keys(value).forEach((dataKey) => {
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

  function createButton(text, title) {
    return createElement("button", {
      className: "jh-button",
      type: "button",
      title: title || text,
      text: text,
    });
  }

  function createToast() {
    return createElement("div", {
      className: "jh-toast",
      role: "status",
      ariaLive: "polite",
    });
  }

  function showToast(root, message) {
    var toast = root.querySelector(".jh-toast");
    toast.textContent = message;
    toast.classList.add("is-visible");
    window.setTimeout(() => {
      toast.classList.remove("is-visible");
    }, 1600);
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

  function looksLikeJson(text) {
    if (!text || text.length < 2) {
      return false;
    }

    var first = text[0];
    var last = text[text.length - 1];
    if (!((first === "{" && last === "}") || (first === "[" && last === "]"))) {
      return false;
    }

    var index = 1;
    while (index < text.length - 1 && isJsonWhitespace(text[index])) {
      index += 1;
    }
    if (index >= text.length - 1) {
      return true;
    }

    var next = text[index];
    if (first === "{") {
      return next === '"' || next === "}";
    }

    return (
      next === '"' ||
      next === "{" ||
      next === "[" ||
      next === "-" ||
      next === "t" ||
      next === "f" ||
      next === "n" ||
      next === "]" ||
      (next >= "0" && next <= "9")
    );
  }

  function isJsonWhitespace(char) {
    return char === " " || char === "\n" || char === "\r" || char === "\t";
  }

  /**
   * 渲染一个 JSON 值(对象 / 数组 / 原始值)为可折叠的树节点。
   *
   * @param {*} value       当前值
   * @param {string} key    当前 key(根节点为空)
   * @param {string} path   JSONPath,根节点为 "$"
   * @param {boolean} isRoot 是否为根节点
   * @param {Object} [opts] 选项:
   *   - enableInlineDecode {boolean} 为字符串行渲染"解析"按钮
   */
  function renderValue(value, key, path, isRoot, opts) {
    if (value === null || typeof value !== "object") {
      return renderPrimitiveRow(value, key, path, isRoot, opts);
    }

    var isArray = Array.isArray(value);
    var keys = isArray ? value.map((_, index) => index) : Object.keys(value);
    var currentPath = path || "$";
    var node = createElement("div", {
      className: "jh-node",
      dataset: {
        path: currentPath,
        search: buildSearchText(key, currentPath, value),
      },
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
      createElement("span", {
        className: "jh-brace",
        text: isArray ? "[" : "{",
      }),
      createElement("span", {
        className: "jh-count",
        text: isArray ? keys.length + " items" : keys.length + " keys",
      }),
    );

    var children = createElement("div", { className: "jh-children" });
    keys.forEach((childKey) => {
      var childValue = value[childKey];
      var childPath = createChildPath(currentPath, childKey, isArray);
      children.appendChild(
        renderValue(childValue, String(childKey), childPath, false, opts),
      );
    });

    var closeRow = createElement("div", { className: "jh-row jh-row-close" });
    closeRow.append(
      createElement("span", { className: "jh-close-spacer" }),
      createElement("span", {
        className: "jh-brace",
        text: isArray ? "]" : "}",
      }),
    );

    toggle.addEventListener("click", () => {
      node.classList.toggle("is-collapsed");
    });

    node.append(row, children, closeRow);
    return node;
  }

  function renderPrimitiveRow(value, key, path, isRoot, opts) {
    opts = opts || {};
    var currentPath = path || "$";
    var row = createElement("div", {
      className: "jh-row jh-row-leaf",
      dataset: {
        path: currentPath,
        search: buildSearchText(key, currentPath, value),
      },
    });

    row.appendChild(createElement("span", { className: "jh-leaf-spacer" }));
    appendKey(row, key, isRoot);
    row.appendChild(renderPrimitiveToken(value));

    if (opts.enableInlineDecode && typeof value === "string") {
      var analysis = analyzeStringValue(value);
      if (analysis.hasResult) {
        var decodeButton = createButton(
          "解析",
          "解析这个字符串中的转义内容或嵌套 JSON",
        );
        decodeButton.className = "jh-inline-action";
        row.appendChild(decodeButton);
        decodeButton.addEventListener("click", () => {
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
        text: formatDisplayString(value),
      });
    }

    if (typeof value === "number") {
      return createElement("span", {
        className: "jh-token jh-token-number",
        text: String(value),
      });
    }

    if (typeof value === "boolean") {
      return createElement("span", {
        className: "jh-token jh-token-boolean",
        text: String(value),
      });
    }

    return createElement("span", {
      className: "jh-token jh-token-null",
      text: "null",
    });
  }

  function formatDisplayString(value) {
    return '"' + value.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
  }

  function appendKey(row, key, isRoot) {
    if (isRoot) {
      row.appendChild(
        createElement("span", { className: "jh-root-label", text: "$" }),
      );
      return;
    }

    row.append(
      createElement("span", { className: "jh-key", text: JSON.stringify(key) }),
      createElement("span", { className: "jh-colon", text: ": " }),
    );
  }

  function createChildPath(parentPath, childKey, parentIsArray) {
    if (parentIsArray) {
      return parentPath + "[" + childKey + "]";
    }

    return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(childKey)
      ? parentPath + "." + childKey
      : parentPath + "[" + JSON.stringify(childKey) + "]";
  }

  function buildSearchText(key, path, value) {
    var text = [key || "", path || "$"];
    if (value === null || typeof value !== "object") {
      text.push(String(value));
    }
    return text.join(" ");
  }

  function setCollapsed(root, shouldCollapse) {
    root.querySelectorAll(".jh-node").forEach((node) => {
      if (node.querySelector(".jh-toggle:not(.is-empty)")) {
        node.classList.toggle("is-collapsed", shouldCollapse);
      }
    });
  }

  function filterTree(root, keyword) {
    var normalized = keyword.trim().toLowerCase();
    var nodes = root.querySelectorAll("[data-search]");

    root.querySelectorAll(".jh-match").forEach((node) => {
      node.classList.remove("jh-match");
    });
    root.querySelectorAll(".jh-hidden-by-search").forEach((node) => {
      node.classList.remove("jh-hidden-by-search");
    });

    if (!normalized) {
      return;
    }

    var keep = new Set();
    var markKeep = (node) => {
      if (node) {
        keep.add(node);
      }
    };

    nodes.forEach((node) => {
      var matched =
        (node.dataset.search || "").toLowerCase().indexOf(normalized) !== -1;
      node.classList.toggle("jh-match", matched);
      if (!matched) {
        return;
      }

      markKeep(node);
      node.querySelectorAll("[data-search]").forEach(markKeep);

      var parent = node.parentElement;
      while (parent && parent !== root) {
        parent.classList.remove("is-collapsed");
        if (parent.hasAttribute("data-search")) {
          markKeep(parent);
        }
        parent = parent.parentElement;
      }
    });

    nodes.forEach((node) => {
      if (!keep.has(node)) {
        node.classList.add("jh-hidden-by-search");
      }
    });
  }

  /** 分析一个字符串:是否内嵌 JSON、是否含可解码的转义。 */
  function analyzeStringValue(value) {
    var result = {
      hasResult: false,
      hasDirectJson: false,
      directJson: null,
      decodedText: "",
      hasDecodedJson: false,
      decodedJson: null,
    };

    var trimmed = value.trim();
    if (looksLikeJson(trimmed)) {
      try {
        result.directJson = JSON.parse(trimmed);
        result.hasDirectJson = true;
        result.hasResult = true;
      } catch (error) {
        // 字符串像 JSON 但不合法时,继续尝试普通转义解析。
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
        // 非标准转义保留原值,不强行猜测。
      }
    }

    return result;
  }

  function decodeEscapedString(value) {
    // 只把输入当成 JSON 字符串字面量来解析,不执行任何代码。
    // 约定:解析失败时主动抛出,由所有调用方(tryParseJson / tryDecodeEscapedString /
    // analyzeStringValue)自行 try/catch 处理——保持与旧实现一致的控制流。
    var wrapped =
      '"' +
      value
        .replace(/"/g, '\\"')
        .replace(/\n/g, "\\n")
        .replace(/\r/g, "\\r")
        .replace(/\t/g, "\\t") +
      '"';
    // pi-lens-ignore: unchecked-throwing-call-js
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
        text: "解析结果 · " + path,
      }),
    );

    if (analysis.hasDirectJson) {
      panel.appendChild(
        renderDecodedJson("字符串内嵌 JSON", analysis.directJson),
      );
    }

    if (analysis.hasDecodedJson) {
      panel.appendChild(renderDecodedJson("转义后 JSON", analysis.decodedJson));
    } else if (analysis.decodedText) {
      panel.appendChild(
        createElement("pre", {
          className: "jh-decoded-text",
          text: analysis.decodedText,
        }),
      );
    }

    row.insertAdjacentElement("afterend", panel);
  }

  function renderDecodedJson(title, value) {
    var wrapper = createElement("div", { className: "jh-decoded-json" });
    wrapper.appendChild(
      createElement("div", { className: "jh-decoded-label", text: title }),
    );
    wrapper.appendChild(renderValue(value, "", "$", true));
    return wrapper;
  }

  /* ------------------------------------------------------------------ *
   *  剪贴板复制                                                         *
   * ------------------------------------------------------------------ */

  function copyText(text) {
    if (!text) {
      return Promise.resolve(false);
    }

    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard
        .writeText(text)
        .catch(() => fallbackCopy(text))
        .then(() => true);
    }

    return fallbackCopy(text).then(() => true);
  }

  function fallbackCopy(text) {
    var textarea = createElement("textarea", {
      className: "jh-copy-buffer",
      value: text,
    });
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
    return Promise.resolve();
  }

  /* ------------------------------------------------------------------ *
   *  转义 / 嵌套 JSON 解析(不含 eval)                 *
   * ------------------------------------------------------------------ */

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
    var pushUnique = (list, item) => {
      if (typeof item === "string" && list.indexOf(item) === -1) {
        list.push(item);
      }
    };

    var unquoted = unwrapQuotedText(text);
    if (unquoted !== text) {
      pushUnique(candidates, unquoted);
      pushUnique(candidates, decodeLooseQuotedJsonText(unquoted));
    }

    [text, unquoted].forEach((candidate) => {
      var decoded = tryDecodeEscapedString(candidate);
      if (decoded.ok) {
        pushUnique(candidates, decoded.value.trim());
      }
    });

    // 方案 A:整段转义解码。最常见的用法是"整段 JSON 被转义成字符串字面量",
    // 例如从日志复制来的 {\"code\":200}。这里把输入当作字符串内容直接包引号
    // 解码(而不是先把引号预转义),逐层解开嵌套转义,每层得到一份候选。
    var decodedWhole = text.trim();
    for (var depth = 0; depth < 4; depth += 1) {
      try {
        decodedWhole = JSON.parse(
          '"' +
            decodedWhole
              .replace(/\n/g, "\\n")
              .replace(/\r/g, "\\r")
              .replace(/\t/g, "\\t") +
            '"',
        );
      } catch (error) {
        break;
      }
      pushUnique(candidates, decodedWhole.trim());
    }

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

      if (
        typeof parsed.value !== "string" ||
        !shouldParseStringAgain(parsed.value)
      ) {
        return parsed;
      }

      current = parsed.value.trim();
    }

    return { ok: false, value: null };
  }

  function shouldParseStringAgain(value) {
    var text = value.trim();
    return (
      Boolean(text) &&
      (isJsonStart(text[0]) ||
        text.indexOf('\\"') !== -1 ||
        text.indexOf("\\{") !== -1 ||
        text.indexOf("\\[") !== -1)
    );
  }

  function unwrapQuotedText(text) {
    var source = String(text || "").trim();
    if (
      source.length >= 2 &&
      source[0] === '"' &&
      source[source.length - 1] === '"'
    ) {
      return source.slice(1, -1);
    }

    return source;
  }

  function decodeLooseQuotedJsonText(text) {
    return String(text || "")
      .replace(/\\\\"/g, "\u0000")
      .replace(/\\"/g, '"')
      .replace(/\u0000/g, '\\"');
  }

  function deepResolveEscapedStrings(value) {
    if (Array.isArray(value)) {
      return value.map(deepResolveEscapedStrings);
    }

    if (value && typeof value === "object") {
      return Object.keys(value).reduce((next, key) => {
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
    if (
      !isJsonStart(first) &&
      source !== "true" &&
      source !== "false" &&
      source !== "null"
    ) {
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

    // 只修复字符串字面量内部的真实控制字符,保留 JSON 结构外的空白。
    for (var index = 0; index < text.length; index += 1) {
      var char = text[index];

      if (!inString) {
        result += char;
        if (char === '"') {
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

      if (char === '"') {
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

  function tryDecodeEscapedString(value) {
    try {
      return { ok: true, value: decodeEscapedString(value) };
    } catch (error) {
      return { ok: false, value: "" };
    }
  }

  function isJsonStart(char) {
    return (
      char === "{" ||
      char === "[" ||
      char === '"' ||
      char === "-" ||
      (char >= "0" && char <= "9")
    );
  }

  var THEME_SETTING_KEY = "jsonHelperTheme";

  function isExtensionPage() {
    return window.location && window.location.protocol === "chrome-extension:";
  }

  function hasExtensionStorage() {
    return (
      typeof chrome !== "undefined" && chrome.storage && chrome.storage.local
    );
  }

  function readStoredTheme() {
    if (!isExtensionPage()) {
      return "dark";
    }

    try {
      return window.localStorage.getItem(THEME_SETTING_KEY) === "light"
        ? "light"
        : "dark";
    } catch (error) {
      return "dark";
    }
  }

  function writeStoredTheme(theme) {
    if (isExtensionPage()) {
      try {
        window.localStorage.setItem(THEME_SETTING_KEY, theme);
      } catch (error) {
        // 存储不可用时仍保持当前页面内的主题。
      }
    }

    if (hasExtensionStorage()) {
      var payload = {};
      payload[THEME_SETTING_KEY] = theme;
      chrome.storage.local.set(payload);
    }
  }

  function loadStoredTheme(callback) {
    var fallback = readStoredTheme();
    if (!hasExtensionStorage()) {
      callback(fallback);
      return;
    }

    chrome.storage.local.get(THEME_SETTING_KEY, (result) => {
      if (chrome.runtime && chrome.runtime.lastError) {
        callback(fallback);
        return;
      }

      var stored = result && result[THEME_SETTING_KEY];
      callback(stored === "light" || stored === "dark" ? stored : fallback);
    });
  }

  function applyTheme(root, isDark) {
    if (!root) {
      return;
    }

    root.classList.toggle("is-dark", isDark);
    root.classList.toggle("is-light", !isDark);
  }

  window.JSONHelper = {
    createElement: createElement,
    createButton: createButton,
    createToast: createToast,
    showToast: showToast,
    formatBytes: formatBytes,
    looksLikeJson: looksLikeJson,
    renderValue: renderValue,
    renderPrimitiveRow: renderPrimitiveRow,
    renderPrimitiveToken: renderPrimitiveToken,
    formatDisplayString: formatDisplayString,
    appendKey: appendKey,
    createChildPath: createChildPath,
    buildSearchText: buildSearchText,
    setCollapsed: setCollapsed,
    filterTree: filterTree,
    analyzeStringValue: analyzeStringValue,
    decodeEscapedString: decodeEscapedString,
    toggleDecodedPanel: toggleDecodedPanel,
    renderDecodedJson: renderDecodedJson,
    copyText: copyText,
    fallbackCopy: fallbackCopy,
    parseEscapedInput: parseEscapedInput,
    tryParseJson: tryParseJson,
    deepResolveEscapedStrings: deepResolveEscapedStrings,
    readStoredTheme: readStoredTheme,
    writeStoredTheme: writeStoredTheme,
    loadStoredTheme: loadStoredTheme,
    applyTheme: applyTheme,
  };
})();
