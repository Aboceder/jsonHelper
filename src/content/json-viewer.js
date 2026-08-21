(() => {
  var HTML = window.JSONHelper;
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
        window.setTimeout(() => {
          renderIfCurrentPageIsJson(retryCount + 1);
        }, 120);
      }
      return;
    }

    var rawJson = pageText.trim();
    if (!HTML.looksLikeJson(rawJson)) {
      return;
    }

    if (rawJson.length > MAX_AUTO_RENDER_BYTES) {
      replacePageWithLargeFileGate(rawJson);
      return;
    }

    try {
      renderJsonDocument(rawJson, JSON.parse(rawJson));
    } catch (error) {
      // 普通页面中也可能出现类似 JSON 的文本,解析失败时保持原页面不变。
    }
  }

  function readPlainPageText() {
    if (!document.body) {
      return "";
    }

    var helperSource = document.getElementById("json-helper-source");
    if (helperSource) {
      return String(
        helperSource.innerText || helperSource.textContent || "",
      ).trim();
    }

    var contentType = String(document.contentType || "").toLowerCase();
    var isJsonResponse = contentType.indexOf("json") !== -1;
    var text = "";

    if (isJsonResponse) {
      text =
        readSinglePlainTextContainer() ||
        document.body.innerText ||
        document.body.textContent ||
        "";
      return extractJsonFromText(text);
    }

    text = readSinglePlainTextContainer();
    if (text) {
      text = String(text || "").trim();
      return HTML.looksLikeJson(text) ? text : "";
    }

    text = readSparsePlainJsonDocument();
    return extractJsonFromText(text);
  }

  function readSparsePlainJsonDocument() {
    var children = Array.prototype.filter.call(
      document.body.children,
      (child) =>
        !child.hidden &&
        child.tagName !== "SCRIPT" &&
        child.tagName !== "STYLE",
    );

    if (children.length > 3) {
      return "";
    }

    var text = String(
      document.body.innerText || document.body.textContent || "",
    ).trim();
    var firstObject = text.indexOf("{");
    var firstArray = text.indexOf("[");
    var firstJsonIndex =
      firstObject === -1
        ? firstArray
        : firstArray === -1
          ? firstObject
          : Math.min(firstObject, firstArray);

    if (firstJsonIndex === -1 || firstJsonIndex > 80) {
      return "";
    }

    return text;
  }

  function extractJsonFromText(text) {
    text = String(text || "").trim();
    if (HTML.looksLikeJson(text)) {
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
      "[": "]",
    };

    for (var index = startIndex + 1; index < text.length; index += 1) {
      var char = text[index];

      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (char === "\\") {
          escaped = true;
        } else if (char === '"') {
          inString = false;
        }
        continue;
      }

      if (char === '"') {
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
    var children = Array.prototype.filter.call(
      document.body.children,
      (child) =>
        !child.hidden &&
        child.tagName !== "SCRIPT" &&
        child.tagName !== "STYLE",
    );

    if (children.length === 0) {
      return document.body.textContent || "";
    }

    if (children.length === 1 && children[0].tagName === "PRE") {
      return children[0].innerText || children[0].textContent || "";
    }

    return "";
  }

  function replacePageWithLargeFileGate(rawJson) {
    if (document.getElementById(ROOT_ID)) {
      return;
    }

    document.documentElement.classList.add("json-helper-active");
    document.body.textContent = "";

    var root = HTML.createElement("main", {
      id: ROOT_ID,
      className: "jh-root jh-gate",
    });

    var panel = HTML.createElement("section", { className: "jh-gate-panel" });
    panel.appendChild(
      HTML.createElement("p", { className: "jh-kicker", text: "JSON Helper" }),
    );
    panel.appendChild(
      HTML.createElement("h1", {
        text: "这个 JSON 比较大",
      }),
    );
    panel.appendChild(
      HTML.createElement("p", {
        className: "jh-gate-copy",
        text: "检测到当前页面像是 JSON,但体积超过 2MB。为避免浏览器卡死,先暂停自动渲染。",
      }),
    );

    var actions = HTML.createElement("div", { className: "jh-gate-actions" });
    var renderButton = HTML.createButton("格式化查看", "现在解析并渲染 JSON");
    var rawButton = HTML.createButton("保留原文", "显示浏览器原始文本");
    actions.append(renderButton, rawButton);
    panel.appendChild(actions);
    root.appendChild(panel);
    document.body.appendChild(root);

    renderButton.addEventListener("click", () => {
      try {
        renderJsonDocument(rawJson, JSON.parse(rawJson));
      } catch (error) {
        showParseError(root, error, rawJson);
      }
    });

    rawButton.addEventListener("click", () => {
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
      isDark: true,
    };

    var root = HTML.createElement("main", {
      id: ROOT_ID,
      className: "jh-root is-dark",
    });

    var toolbar = createToolbar(state, root);
    var viewerShell = HTML.createElement("section", {
      className: "jh-viewer-shell",
    });
    var treeView = HTML.createElement("div", {
      className: "jh-tree-view",
      role: "tree",
      ariaLabel: "格式化 JSON",
    });
    var rawView = HTML.createElement("pre", {
      className: "jh-raw-view",
      text: state.formattedJson,
    });

    rawView.hidden = true;
    treeView.appendChild(
      HTML.renderValue(data, "", "", true, { enableInlineDecode: true }),
    );
    viewerShell.append(treeView, rawView);
    root.append(toolbar, viewerShell, HTML.createToast());
    document.body.appendChild(root);
  }

  function createToolbar(state, root) {
    var toolbar = HTML.createElement("header", { className: "jh-toolbar" });
    var brand = HTML.createElement("div", { className: "jh-brand" });
    brand.append(
      HTML.createElement("span", { className: "jh-brand-mark", text: "{}" }),
      HTML.createElement("strong", { text: "JSON Helper" }),
      HTML.createElement("span", {
        className: "jh-size",
        text: HTML.formatBytes(state.rawJson.length),
      }),
    );

    var search = HTML.createElement("input", {
      className: "jh-search",
      type: "search",
      placeholder: "搜索 key / value / path",
      ariaLabel: "搜索 JSON 内容",
    });

    var expandButton = HTML.createButton("展开", "展开全部节点");
    var collapseButton = HTML.createButton("折叠", "折叠全部节点");
    var rawButton = HTML.createButton("Raw", "切换原始 JSON 文本");
    var copyButton = HTML.createButton("复制", "复制当前 JSON");
    var themeButton = HTML.createButton("主题", "切换深色和浅色主题");

    expandButton.addEventListener("click", () => {
      HTML.setCollapsed(root, false);
    });

    collapseButton.addEventListener("click", () => {
      HTML.setCollapsed(root, true);
    });

    rawButton.addEventListener("click", () => {
      state.isRawMode = !state.isRawMode;
      root.querySelector(".jh-tree-view").hidden = state.isRawMode;
      root.querySelector(".jh-raw-view").hidden = !state.isRawMode;
      rawButton.classList.toggle("is-active", state.isRawMode);
    });

    copyButton.addEventListener("click", () => {
      HTML.copyText(
        state.isRawMode ? state.formattedJson : state.formattedJson,
      ).then(() => {
        HTML.showToast(root, "已复制 JSON");
      });
    });

    themeButton.addEventListener("click", () => {
      state.isDark = !state.isDark;
      root.classList.toggle("is-dark", state.isDark);
      root.classList.toggle("is-light", !state.isDark);
    });

    search.addEventListener("input", () => {
      HTML.filterTree(root, search.value);
    });

    var actions = HTML.createElement("nav", {
      className: "jh-actions",
      ariaLabel: "JSON 操作",
    });
    actions.append(
      search,
      expandButton,
      collapseButton,
      rawButton,
      copyButton,
      themeButton,
    );
    toolbar.append(brand, actions);
    return toolbar;
  }

  function showParseError(root, error, rawJson) {
    root.textContent = "";
    var panel = HTML.createElement("section", { className: "jh-gate-panel" });
    panel.append(
      HTML.createElement("p", { className: "jh-kicker", text: "JSON Helper" }),
      HTML.createElement("h1", { text: "解析失败" }),
      HTML.createElement("p", {
        className: "jh-gate-copy",
        text:
          error && error.message ? error.message : "当前内容不是合法 JSON。",
      }),
      HTML.createElement("pre", {
        className: "jh-error-raw",
        text: rawJson.slice(0, 2000),
      }),
    );
    root.appendChild(panel);
  }
})();
