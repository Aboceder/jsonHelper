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
  // 单次批量渲染的节点数上限。大 JSON 渲染到这里会留一个"继续渲染"按钮，
  // 避免一次构造几十万 DOM 节点把页面卡死。
  var RENDER_CHUNK = 4000;
  // 渲染递归深度上限（V8 默认栈约 1 万帧，每层渲染占 2 帧左右）。
  var MAX_DEPTH = 400;
  // 超过这个长度的字符串先截断显示，避免一个 base64 字段把整页撑爆。
  var MAX_TOKEN_CHARS = 400;
  // 超长字符串不再做内联"解析"分析（trim + JSON.parse 代价太高）。
  var MAX_INLINE_DECODE_CHARS = 100000;
  // 参与搜索的值最多保留这么长。
  var MAX_SEARCH_TEXT_CHARS = 2000;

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
      } else if (/^aria[A-Z]/.test(key)) {
        // ariaLive → aria-live（直接赋值会生成大小写错误的属性名）
        element.setAttribute("aria-" + key.slice(4).toLowerCase(), value);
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

  var toastTimers = new WeakMap();

  function showToast(root, message) {
    var toast = root.querySelector(".jh-toast");
    if (!toast) {
      return;
    }

    toast.textContent = message;
    toast.classList.add("is-visible");

    // 连续触发时重置计时，否则前一次的定时器会提前关掉新提示。
    var timer = toastTimers.get(root);
    if (timer) {
      window.clearTimeout(timer);
    }
    toastTimers.set(
      root,
      window.setTimeout(() => {
        toast.classList.remove("is-visible");
      }, 1600),
    );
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
   *   - budget {Object} createBudget() 返回的节流对象
   *   - depth {number} 当前递归深度
   */
  function renderValue(value, key, path, isRoot, opts) {
    opts = opts || {};
    var depth = opts.depth || 0;

    if (opts.budget) {
      opts.budget.remaining -= 1;
      opts.budget.used += 1;
      if (depth + 1 > opts.budget.maxDepth) {
        opts.budget.maxDepth = depth + 1;
      }
    }

    if (value === null || typeof value !== "object") {
      return renderPrimitiveRow(value, key, path, isRoot, opts);
    }

    var isArray = Array.isArray(value);
    var keys = isArray ? value.map((_, index) => index) : Object.keys(value);
    var currentPath = path || "$";
    var kindLabel = isArray ? "数组" : "对象";
    var node = createElement("div", {
      className: "jh-node",
      dataset: { kind: kindLabel },
    });

    registerSearchText(node, buildSearchText(key, currentPath, value));

    if (keys.length === 0) {
      node.dataset.empty = "1";
    }
    node.setAttribute("role", "treeitem");
    node.setAttribute("aria-level", String(depth + 1));

    var row = createElement("div", { className: "jh-row jh-row-branch" });
    var toggle = createButton("", "折叠" + kindLabel);
    toggle.className = "jh-toggle";
    toggle.setAttribute("aria-label", "折叠" + kindLabel);

    if (keys.length === 0) {
      toggle.disabled = true;
      toggle.classList.add("is-empty");
    } else {
      node.setAttribute("aria-expanded", "true");
    }

    row.appendChild(toggle);
    appendKey(row, key, isRoot, currentPath);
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

    var children = createElement("div", {
      className: "jh-children",
      role: "group",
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
      setNodeCollapsed(node, !node.classList.contains("is-collapsed"));
    });

    node.append(row, children, closeRow);

    if (keys.length > 0) {
      renderBranchChildren(children, value, keys, currentPath, isArray, opts, 0);
    }

    return node;
  }

  function createBudget(limit) {
    return {
      remaining: limit || RENDER_CHUNK,
      used: 0,
      maxDepth: 0,
    };
  }

  function setNodeCollapsed(node, collapsed) {
    node.classList.toggle("is-collapsed", collapsed);

    if (node.hasAttribute("aria-expanded")) {
      node.setAttribute("aria-expanded", collapsed ? "false" : "true");
    }

    var row = node.firstElementChild;
    var toggle = row && row.querySelector(".jh-toggle");
    if (toggle) {
      var text = (collapsed ? "展开" : "折叠") + (node.dataset.kind || "");
      toggle.title = text;
      toggle.setAttribute("aria-label", text);
    }
  }

  /**
   * 分批渲染子节点。节点预算用完后停手并留一个"继续渲染"按钮，
   * 避免大 JSON（几 MB / 几十万节点）一次性建 DOM 把标签页卡死。
   */
  function renderBranchChildren(
    container,
    value,
    keys,
    currentPath,
    isArray,
    opts,
    from,
  ) {
    var childOpts = {
      budget: opts.budget,
      depth: (opts.depth || 0) + 1,
      enableInlineDecode: opts.enableInlineDecode,
      onTreeGrow: opts.onTreeGrow,
    };

    if (childOpts.depth > MAX_DEPTH) {
      container.appendChild(
        createElement("div", {
          className: "jh-row jh-note",
          text:
            "嵌套超过 " +
            MAX_DEPTH +
            " 层，其余 " +
            (keys.length - (from || 0)) +
            " 项已省略",
        }),
      );
      return;
    }

    var index = from || 0;
    for (; index < keys.length; index += 1) {
      if (childOpts.budget && childOpts.budget.remaining <= 0) {
        break;
      }

      var childKey = keys[index];
      container.appendChild(
        renderValue(
          value[childKey],
          String(childKey),
          createChildPath(currentPath, childKey, isArray),
          false,
          childOpts,
        ),
      );
    }

    if (index >= keys.length) {
      return;
    }

    var remaining = keys.length - index;
    var moreRow = createElement("div", { className: "jh-row jh-note" });
    var moreButton = createButton(
      "继续渲染 " + remaining + " 项",
      "大 JSON 分批渲染，避免卡顿",
    );
    moreButton.className = "jh-button jh-inline-action jh-more";
    moreButton.addEventListener("click", () => {
      moreRow.remove();
      if (childOpts.budget) {
        childOpts.budget.remaining += RENDER_CHUNK;
      }
      renderBranchChildren(
        container,
        value,
        keys,
        currentPath,
        isArray,
        opts,
        index,
      );

      // 新节点也要参与当前的搜索过滤 / 高亮。
      if (opts.onTreeGrow) {
        opts.onTreeGrow();
      }
    });
    moreRow.appendChild(moreButton);
    container.appendChild(moreRow);
  }

  function renderPrimitiveRow(value, key, path, isRoot, opts) {
    opts = opts || {};
    var currentPath = path || "$";
    var row = createElement("div", { className: "jh-row jh-row-leaf" });
    registerSearchText(row, buildSearchText(key, currentPath, value));

    row.appendChild(createElement("span", { className: "jh-leaf-spacer" }));
    appendKey(row, key, isRoot, currentPath);

    if (typeof value === "string" && value.length > MAX_TOKEN_CHARS) {
      appendTruncatedString(row, value);
    } else {
      row.appendChild(renderPrimitiveToken(value));
    }

    if (
      opts.enableInlineDecode &&
      typeof value === "string" &&
      value.length <= MAX_INLINE_DECODE_CHARS
    ) {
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
    var token;
    var copyValue = value === null ? "null" : String(value);

    if (typeof value === "string") {
      token = createElement("span", {
        className: "jh-token jh-token-string jh-copyable",
        text: formatDisplayString(value),
      });
    } else if (typeof value === "number") {
      token = createElement("span", {
        className: "jh-token jh-token-number jh-copyable",
        text: String(value),
      });

      var stamp = describeTimestamp(value);
      if (stamp) {
        token.title = "点击复制值\n" + stamp;
      }
    } else if (typeof value === "boolean") {
      token = createElement("span", {
        className: "jh-token jh-token-boolean jh-copyable",
        text: String(value),
      });
    } else {
      token = createElement("span", {
        className: "jh-token jh-token-null jh-copyable",
        text: "null",
      });
    }

    if (!token.title) {
      token.title = "点击复制值";
    }
    token.addEventListener("click", () => {
      if (isSelectingText()) {
        return;
      }
      copyWithToast(token, copyValue, "已复制值 " + shorten(copyValue, 40));
    });

    return token;
  }

  /** 超长字符串先显示前 MAX_TOKEN_CHARS 个字符，点击展开完整内容。 */
  function appendTruncatedString(row, value) {
    var expanded = false;
    var token = createElement("span", {
      className: "jh-token jh-token-string jh-copyable",
      text: formatDisplayString(value.slice(0, MAX_TOKEN_CHARS)) + '…"',
    });
    token.title = "点击复制完整值";

    var toggle = createButton(
      "展开全文 (" + value.length + " 字符)",
      "展开完整字符串",
    );
    toggle.className = "jh-inline-action jh-text-action";

    token.addEventListener("click", () => {
      if (isSelectingText()) {
        return;
      }
      copyWithToast(token, value, "已复制完整值 (" + value.length + " 字符)");
    });

    toggle.addEventListener("click", () => {
      expanded = !expanded;
      token.textContent = expanded
        ? formatDisplayString(value)
        : formatDisplayString(value.slice(0, MAX_TOKEN_CHARS)) + '…"';
      toggle.textContent = expanded
        ? "收起"
        : "展开全文 (" + value.length + " 字符)";
    });

    row.append(token, toggle);
  }

  /** 10 位秒 / 13 位毫秒时间戳转成本地时间，其余数字返回空串。 */
  function describeTimestamp(value) {
    if (!Number.isInteger(value)) {
      return "";
    }

    var seconds = 0;
    if (value >= 1e9 && value < 4.2e9) {
      seconds = value;
    } else if (value >= 1e12 && value < 4.2e12) {
      seconds = value / 1000;
    } else {
      return "";
    }

    var date = new Date(seconds * 1000);
    if (Number.isNaN(date.getTime())) {
      return "";
    }

    return date.toLocaleString() + "（时间戳）";
  }

  // 显示用：必须把控制字符（\n \t \r \b \f \u0000…）也转义掉，
  // 否则真实换行会把一个值撑成多行，树形缩进结构就乱了。
  // 交给 JSON.stringify 处理：它一次性转义引号、反斜杠和所有控制字符。
  function formatDisplayString(value) {
    return JSON.stringify(String(value));
  }

  function appendKey(row, key, isRoot, path) {
    var currentPath = path || "$";

    if (isRoot) {
      var rootLabel = createElement("span", {
        className: "jh-root-label jh-copyable",
        text: "$",
        title: "点击复制 path",
      });
      attachPathCopy(rootLabel, currentPath);
      row.appendChild(rootLabel);
      return;
    }

    var keyLabel = createElement("span", {
      className: "jh-key jh-copyable",
      text: JSON.stringify(key),
      title: "点击复制 path",
    });
    attachPathCopy(keyLabel, currentPath);

    row.append(
      keyLabel,
      createElement("span", { className: "jh-colon", text: ": " }),
    );
  }

  function attachPathCopy(element, path) {
    element.addEventListener("click", () => {
      if (isSelectingText()) {
        return;
      }
      copyWithToast(element, path, "已复制 " + shorten(path, 60));
    });
  }

  // 用户正在划词选择时不要抢着复制，否则手动选中再复制的习惯会被打断。
  function isSelectingText() {
    if (!window.getSelection) {
      return false;
    }

    var selection = window.getSelection();
    return Boolean(selection && String(selection).trim());
  }

  function shorten(text, max) {
    return text.length > max ? text.slice(0, max - 1) + "…" : text;
  }

  function copyWithToast(element, text, message) {
    copyText(text)
      .then((copied) => {
        notify(element, copied ? message : "复制失败，请手动选择文本");
      })
      .catch(() => {
        notify(element, "复制失败，请手动选择文本");
      });
  }

  function notify(element, message) {
    var host = element && element.closest ? element.closest(".jh-root") : null;
    if (host) {
      showToast(host, message);
    }
  }

  function createChildPath(parentPath, childKey, parentIsArray) {
    if (parentIsArray) {
      return parentPath + "[" + childKey + "]";
    }

    return /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(childKey)
      ? parentPath + "." + childKey
      : parentPath + "[" + JSON.stringify(childKey) + "]";
  }

  // 搜索文本放 WeakMap，不写成 DOM 属性：一个属性就是一份字符串副本，
  // 大 JSON 下等于把整份数据再存一遍。
  var searchTexts = new WeakMap();
  var highlightedText = new WeakMap();
  var highlightedElements = new WeakMap();

  function registerSearchText(element, text) {
    searchTexts.set(element, text);
  }

  var SEARCHABLE_SELECTOR = ".jh-node, .jh-row-leaf";

  function clearHighlight(root) {
    var elements = highlightedElements.get(root);
    if (!elements) {
      return;
    }

    elements.forEach((element) => {
      var original = highlightedText.get(element);
      if (typeof original === "string") {
        element.textContent = original;
      }
    });
    highlightedElements.delete(root);
  }

  /** 把命中行里的 key / 值切开，用 <mark> 包住匹配片段。 */
  function highlightRow(row, needle, bucket) {
    var lower = needle.toLowerCase();

    row.querySelectorAll(".jh-key, .jh-token").forEach((element) => {
      var original = highlightedText.get(element);
      if (typeof original !== "string") {
        original = element.textContent;
      }

      var haystack = original.toLowerCase();
      var index = haystack.indexOf(lower);
      if (index === -1) {
        return;
      }

      element.textContent = "";
      var cursor = 0;
      while (index !== -1) {
        if (index > cursor) {
          element.append(original.slice(cursor, index));
        }

        var mark = createElement("mark", { className: "jh-mark" });
        mark.textContent = original.slice(index, index + needle.length);
        element.appendChild(mark);

        cursor = index + needle.length;
        index = haystack.indexOf(lower, cursor);
      }

      if (cursor < original.length) {
        element.append(original.slice(cursor));
      }

      highlightedText.set(element, original);
      bucket.push(element);
    });
  }

  function buildSearchText(key, path, value) {
    var text = [key || "", path || "$"];
    if (value === null || typeof value !== "object") {
      // 超长值只留开头，避免整个 base64 都进搜索表。
      text.push(String(value).slice(0, MAX_SEARCH_TEXT_CHARS));
    }
    return text.join(" ");
  }

  function setCollapsed(root, shouldCollapse) {
    // 用渲染时记下的 data-empty 判断，避免每个节点再查一遍子孙。
    root.querySelectorAll(".jh-node").forEach((node) => {
      if (!node.dataset.empty) {
        setNodeCollapsed(node, shouldCollapse);
      }
    });
  }

  /** 只展开前 maxExpandedLevel 层，更深的节点折叠。level 0 = 全部折叠。 */
  function collapseToDepth(root, maxExpandedLevel) {
    root.querySelectorAll(".jh-node").forEach((node) => {
      if (node.dataset.empty) {
        return;
      }

      var level = Number(node.getAttribute("aria-level")) || 1;
      setNodeCollapsed(node, level > maxExpandedLevel);
    });
  }

  // 搜索会自动展开命中节点的祖先，这里记住它们，清空搜索时还原折叠状态。
  var searchExpansion = new WeakMap();

  function restoreSearchExpansion(root) {
    var expanded = searchExpansion.get(root);
    if (!expanded) {
      return;
    }

    expanded.forEach((node) => {
      setNodeCollapsed(node, true);
    });
    searchExpansion.delete(root);
  }

  /**
   * 过滤树节点，返回命中数量。
   * 三趟线性遍历：判定命中 → 命中节点及其祖先保留并展开 → 其余隐藏。
   * 不再对每个命中节点重复 querySelectorAll 子孙。
   */
  function filterTree(root, keyword) {
    var normalized = keyword.trim().toLowerCase();

    restoreSearchExpansion(root);
    clearHighlight(root);
    root.querySelectorAll(".jh-match").forEach((node) => {
      node.classList.remove("jh-match");
    });
    root.querySelectorAll(".jh-hidden-by-search").forEach((node) => {
      node.classList.remove("jh-hidden-by-search");
    });

    if (!normalized) {
      return 0;
    }

    var nodes = root.querySelectorAll(SEARCHABLE_SELECTOR);
    var keep = new Map();
    var openSubtree = new Map();
    var matchedNodes = [];
    var expanded = [];

    // 1) 命中判定；命中节点的整棵子树都要显示，所以顺带算一次向下传播。
    nodes.forEach((node) => {
      var matched =
        (searchTexts.get(node) || "").toLowerCase().indexOf(normalized) !== -1;
      var parent =
        node.parentElement && node.parentElement.closest
          ? node.parentElement.closest(SEARCHABLE_SELECTOR)
          : null;
      var parentOpen = parent ? openSubtree.get(parent) === true : false;
      var open = matched || parentOpen;

      openSubtree.set(node, open);
      node.classList.toggle("jh-match", matched);

      if (matched) {
        matchedNodes.push(node);
        keep.set(node, true);
      }
    });

    // 2) 命中节点及其祖先链保留，并把折叠的分支展开；碰到已保留的祖先就停，
    //    多个命中共享同一段祖先时不会重复遍历。
    matchedNodes.forEach((node) => {
      if (node.classList.contains("is-collapsed")) {
        setNodeCollapsed(node, false);
        expanded.push(node);
      }

      var ancestor = node.parentElement;
      while (ancestor) {
        if (keep.get(ancestor)) {
          break;
        }
        if (ancestor.classList.contains("jh-node")) {
          keep.set(ancestor, true);
        }
        if (ancestor.classList.contains("is-collapsed")) {
          setNodeCollapsed(ancestor, false);
          expanded.push(ancestor);
        }
        if (ancestor === root) {
          break;
        }
        ancestor = ancestor.parentElement;
      }
    });

    // 3) 其余节点隐藏
    nodes.forEach((node) => {
      var visible = keep.get(node) === true || openSubtree.get(node) === true;
      node.classList.toggle("jh-hidden-by-search", !visible);
    });

    // 4) 命中行内高亮（只处理可见的命中）
    var needle = keyword.trim();
    var bucket = [];
    matchedNodes.forEach((node) => {
      if (node.classList.contains("jh-hidden-by-search")) {
        return;
      }

      var row = node.classList.contains("jh-row")
        ? node
        : node.firstElementChild;
      if (row) {
        highlightRow(row, needle, bucket);
      }
    });
    if (bucket.length > 0) {
      highlightedElements.set(root, bucket);
    }

    if (expanded.length > 0) {
      searchExpansion.set(root, expanded);
    }

    return matchedNodes.length;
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
    // 约定:解析失败时主动抛出,由调用方(tryDecodeEscapedString / analyzeStringValue /
    // deepResolveEscapedStrings)自行 try/catch 处理。
    var wrapped =
      '"' +
      String(value)
        .replace(/"/g, '\\"')
        // 真实控制字符在 JSON 字符串里非法，必须先转义（\\n、\\r、\\t 也走这里）。
        .replace(/[\u0000-\u001f]/g, getJsonControlCharEscape) +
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
    wrapper.appendChild(
      renderValue(value, "", "$", true, { budget: createBudget() }),
    );
    return wrapper;
  }

  /* ------------------------------------------------------------------ *
   *  剪贴板复制                                                         *
   * ------------------------------------------------------------------ */

  function copyText(text) {
    var value = String(text == null ? "" : text);

    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard
        .writeText(value)
        .then(
          () => true,
          () => fallbackCopy(value),
        );
    }

    return fallbackCopy(value);
  }

  function fallbackCopy(text) {
    var textarea = createElement("textarea", {
      className: "jh-copy-buffer",
      value: text,
    });
    document.body.appendChild(textarea);
    textarea.select();

    var copied = false;
    try {
      copied = document.execCommand("copy");
    } catch (error) {
      copied = false;
    }

    textarea.remove();
    return Promise.resolve(copied);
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
        try {
          return decodeEscapedString(value);
        } catch (error) {
          // 解不开（如末尾孤立反斜杠）就保留原值，不要连累整体渲染。
          return value;
        }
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

  // 设置只存 localStorage：workbench 标签页与页面内嵌 iframe 属同一扩展源，
  // 共用一份，且同步读取不会闪烁。不再同时写 chrome.storage.local。
  var THEME_SETTING_KEY = "jsonHelperTheme";
  var ESCAPE_SETTING_KEY = "jsonHelperResolveEscapes";

  function readStoredSettings() {
    var settings = { theme: "dark", resolveEscapes: false };

    try {
      settings.theme =
        window.localStorage.getItem(THEME_SETTING_KEY) === "light"
          ? "light"
          : "dark";
      settings.resolveEscapes =
        window.localStorage.getItem(ESCAPE_SETTING_KEY) === "true";
    } catch (error) {
      // 存储不可用时用默认值，不影响本次使用。
    }

    return settings;
  }

  function writeStoredSettings(next) {
    try {
      if (next.theme) {
        window.localStorage.setItem(THEME_SETTING_KEY, next.theme);
      }
      if (typeof next.resolveEscapes === "boolean") {
        window.localStorage.setItem(
          ESCAPE_SETTING_KEY,
          String(next.resolveEscapes),
        );
      }
    } catch (error) {
      // 存储不可用时仍保持当前页面内的开关状态。
    }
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
    describeTimestamp: describeTimestamp,
    formatDisplayString: formatDisplayString,
    appendKey: appendKey,
    createChildPath: createChildPath,
    buildSearchText: buildSearchText,
    setCollapsed: setCollapsed,
    collapseToDepth: collapseToDepth,
    filterTree: filterTree,
    createBudget: createBudget,
    setNodeCollapsed: setNodeCollapsed,
    analyzeStringValue: analyzeStringValue,
    decodeEscapedString: decodeEscapedString,
    toggleDecodedPanel: toggleDecodedPanel,
    renderDecodedJson: renderDecodedJson,
    copyText: copyText,
    fallbackCopy: fallbackCopy,
    parseEscapedInput: parseEscapedInput,
    tryParseJson: tryParseJson,
    deepResolveEscapedStrings: deepResolveEscapedStrings,
    readStoredSettings: readStoredSettings,
    writeStoredSettings: writeStoredSettings,
    applyTheme: applyTheme,
  };
})();
