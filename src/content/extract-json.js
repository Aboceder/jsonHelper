(() => {
  var FRAME_ID = "json-helper-frame";
  var HELPER_PAGE = "src/workbench/workbench.html";
  var MIN_FRAGMENT_RATIO = 0.9;
  // 超过这个长度不再扫全文找 JSON 片段，避免在大页面上做无意义的解析尝试。
  var MAX_SCAN_LENGTH = 4 * 1024 * 1024;
  // 正文总长超过这个值直接放弃自动接管（手动点图标仍可用）。
  var MAX_AUTO_TEXT_LENGTH = 8 * 1024 * 1024;
  // 单次扫描最多尝试多少个 { / [ 候选。
  var MAX_CANDIDATES = 24;
  // 括号扫描的总工作量上限（按正文长度的倍数），避免一堆不配对的括号把扫描拖成 O(n²)。
  var MAX_SCAN_WORK = 8;
  var MAX_ATTEMPTS = 6;
  var REVEAL_TIMEOUT = 1200;
  var HELPER_ORIGIN = chrome.runtime.getURL("").replace(/\/$/, "");
  var EMBED_BACKGROUND = {
    dark: "#282a36",
    light: "#f6f3ec",
  };

  if (window.top !== window.self || document.getElementById(FRAME_ID)) {
    return;
  }

  var embedded = null;
  var lastTextLength = -1;

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message.type !== "json-helper-extract") {
      return;
    }

    sendResponse({
      json: findJsonPayload(false),
      url: window.location.href,
    });
  });

  scheduleAutoEmbed(0);

  function scheduleAutoEmbed(attempt) {
    if (document.getElementById(FRAME_ID)) {
      return;
    }

    window.setTimeout(() => {
      if (document.getElementById(FRAME_ID)) {
        return;
      }

      // 先用便宜的 textContent 长度判断：
      // 内容没变就不必再花一次 innerText（它会强制布局），直接停止重试。
      var textLength = document.body
        ? String(document.body.textContent || "").length
        : 0;

      if (attempt > 0 && textLength === lastTextLength) {
        return;
      }

      if (textLength > MAX_AUTO_TEXT_LENGTH) {
        return;
      }

      lastTextLength = textLength;

      var rawJson = findJsonPayload(true);
      if (rawJson) {
        embedHelper(rawJson);
        return;
      }

      if (attempt >= MAX_ATTEMPTS) {
        return;
      }

      // 页面加载完成后再等两轮就放弃，避免在普通网页上反复空转扫全文。
      if (document.readyState === "complete" && attempt >= 2) {
        return;
      }

      scheduleAutoEmbed(attempt + 1);
    }, attempt === 0 ? 0 : 200);
  }

  function embedHelper(rawJson) {
    if (document.getElementById(FRAME_ID)) {
      return;
    }

    var iframe = document.createElement("iframe");
    iframe.id = FRAME_ID;
    iframe.src = chrome.runtime.getURL(HELPER_PAGE);
    iframe.setAttribute("title", "JSON Helper");
    // 先隐藏，等 workbench 报出当前主题再显示，避免深浅色底闪一下。
    iframe.style.cssText =
      "position:fixed;inset:0;width:100%;height:100%;border:0;margin:0;padding:0;z-index:2147483646;background:#282a36;opacity:0;pointer-events:none;transition:opacity 120ms ease;";

    (document.body || document.documentElement).appendChild(iframe);

    var helperWindow = iframe.contentWindow;
    var revealed = false;
    var reveal = (background) => {
      if (revealed) {
        return;
      }

      revealed = true;
      if (background) {
        iframe.style.background = background;
      }
      iframe.style.opacity = "1";
      iframe.style.pointerEvents = "auto";
    };

    var onMessage = (event) => {
      if (event.source !== helperWindow) {
        return;
      }

      var data = event.data;
      if (!data || typeof data.type !== "string") {
        return;
      }

      if (data.type === "json-helper-ready") {
        reveal(EMBED_BACKGROUND[data.theme] || EMBED_BACKGROUND.dark);
        helperWindow.postMessage(
          {
            type: "json-helper-init",
            text: rawJson,
            sourceUrl: window.location.href,
          },
          HELPER_ORIGIN,
        );
        return;
      }

      if (data.type === "json-helper-exit") {
        removeHelper();
      }
    };

    embedded = {
      iframe: iframe,
      onMessage: onMessage,
      revealTimer: window.setTimeout(reveal, REVEAL_TIMEOUT),
    };

    window.addEventListener("message", onMessage);
    // 焦点在页面本身而不是 iframe 里时，Esc 仍然可以退出（iframe 内的 Esc 由 workbench 转发）。
    document.addEventListener("keydown", handleExitKey);
  }

  function handleExitKey(event) {
    if (event.key === "Escape") {
      removeHelper();
    }
  }

  function removeHelper() {
    if (!embedded) {
      return;
    }

    var iframe = embedded.iframe;
    window.removeEventListener("message", embedded.onMessage);
    document.removeEventListener("keydown", handleExitKey);
    window.clearTimeout(embedded.revealTimer);
    embedded = null;

    if (iframe && iframe.parentNode) {
      iframe.remove();
    }
  }

  // strict 为 true 时用于自动接管：只接受整页可见文本就是 JSON，
  // 或 JSON 片段几乎占满全文；宽松模式用于用户主动点击图标时提取。
  function findJsonPayload(strict) {
    if (!document.body) {
      return "";
    }

    var visibleText = readVisibleText();
    if (!visibleText) {
      return "";
    }

    var whole = parseJsonCandidate(visibleText);
    if (whole) {
      return whole;
    }

    if (visibleText.length > MAX_SCAN_LENGTH) {
      return "";
    }

    var fragment = findJsonFragmentPayload(visibleText, strict);
    if (!fragment) {
      return "";
    }

    if (strict && fragment.length / visibleText.length < MIN_FRAGMENT_RATIO) {
      return "";
    }

    return fragment;
  }

  /**
   * 遍历正文里的 { / [ 候选，返回解析成功且（宽松模式下）最长的片段。
   * 旧的实现只看第一个候选，页面里前置一个 {name} 之类的占位就再也接管不了。
   */
  function findJsonFragmentPayload(text, strict) {
    var best = "";
    var cursor = 0;
    var tried = 0;
    var scanned = 0;
    var workLimit = text.length * MAX_SCAN_WORK;

    while (
      cursor < text.length &&
      tried < MAX_CANDIDATES &&
      scanned <= workLimit
    ) {
      var start = indexOfJsonOpener(text, cursor);
      if (start === -1) {
        break;
      }

      tried += 1;
      var fragment = readBalancedJson(text, start);
      scanned += fragment ? fragment.length : text.length - start;

      if (!fragment) {
        cursor = start + 1;
        continue;
      }

      cursor = start + fragment.length;

      if (!parseJsonCandidate(fragment)) {
        continue;
      }

      if (strict) {
        if (fragment.length / text.length >= MIN_FRAGMENT_RATIO) {
          return fragment;
        }
        continue;
      }

      if (fragment.length > best.length) {
        best = fragment;
      }
    }

    return best;
  }

  function indexOfJsonOpener(text, from) {
    var objectStart = text.indexOf("{", from);
    var arrayStart = text.indexOf("[", from);

    if (objectStart === -1) {
      return arrayStart;
    }
    if (arrayStart === -1) {
      return objectStart;
    }

    return Math.min(objectStart, arrayStart);
  }

  function readVisibleText() {
    if (!document.body) {
      return "";
    }

    var innerText = String(document.body.innerText || "").trim();
    if (innerText) {
      return innerText;
    }

    return readTextWithoutScripts();
  }

  // innerText 在页面未布局时可能为空,此时用剔除脚本后的 textContent 兜底,
  // 避免把 <script> 里的 JS 源码当成可见文本。
  function readTextWithoutScripts() {
    var clone = document.body.cloneNode(true);
    var removable = clone.querySelectorAll("script, style, noscript, template");
    for (var index = 0; index < removable.length; index += 1) {
      removable[index].remove();
    }

    return String(clone.textContent || "").trim();
  }

  function parseJsonCandidate(text) {
    var trimmed = String(text || "").trim();
    if (trimmed.length < 2) {
      return "";
    }

    var first = trimmed[0];
    if (first !== "{" && first !== "[") {
      return "";
    }

    var data = null;
    try {
      data = JSON.parse(trimmed);
    } catch (error) {
      return "";
    }

    if (!data || typeof data !== "object") {
      return "";
    }

    var isEmpty = Array.isArray(data)
      ? data.length === 0
      : Object.keys(data).length === 0;
    if (isEmpty) {
      return "";
    }

    return trimmed;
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
})();
