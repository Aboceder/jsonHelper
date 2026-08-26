(() => {
  var FRAME_ID = "json-helper-frame";
  var HELPER_PAGE = "src/workbench/workbench.html";

  if (window.top !== window.self || document.getElementById(FRAME_ID)) {
    return;
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message || message.type !== "json-helper-extract") {
      return;
    }

    sendResponse({
      json: extractJsonFromPage(),
      url: window.location.href,
    });
  });

  embedHelperIfCurrentPageIsJson(0);

  function embedHelperIfCurrentPageIsJson(retryCount) {
    if (document.getElementById(FRAME_ID)) {
      return;
    }

    var pageText = readPlainPageText();
    if (!pageText) {
      if (retryCount < 5) {
        window.setTimeout(() => {
          embedHelperIfCurrentPageIsJson(retryCount + 1);
        }, 120);
      }
      return;
    }

    var rawJson = pageText.trim();
    if (!looksLikeJson(rawJson)) {
      return;
    }

    embedHelper(rawJson);
  }

  function embedHelper(rawJson) {
    if (document.getElementById(FRAME_ID)) {
      return;
    }

    var iframe = document.createElement("iframe");
    iframe.id = FRAME_ID;
    iframe.src = chrome.runtime.getURL(HELPER_PAGE);
    iframe.setAttribute("title", "JSON Helper");
    iframe.style.cssText =
      "position:fixed;inset:0;width:100%;height:100%;border:0;margin:0;padding:0;z-index:2147483647;background:#282a36;";

    document.documentElement.style.overflow = "hidden";
    if (document.body) {
      document.body.style.overflow = "hidden";
      document.body.appendChild(iframe);
    } else {
      document.documentElement.appendChild(iframe);
    }

    window.addEventListener("message", (event) => {
      if (event.source !== iframe.contentWindow) {
        return;
      }

      if (!event.data || event.data.type !== "json-helper-ready") {
        return;
      }

      iframe.contentWindow.postMessage(
        {
          type: "json-helper-init",
          text: rawJson,
          sourceUrl: window.location.href,
        },
        event.origin,
      );
    });
  }

  function extractJsonFromPage() {
    var pageText = readPlainPageText();
    if (!pageText) {
      return "";
    }

    var rawJson = pageText.trim();
    return looksLikeJson(rawJson) ? rawJson : "";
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
      return looksLikeJson(text) ? text : "";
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
        child.tagName !== "STYLE" &&
        child.id !== FRAME_ID,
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
        child.tagName !== "STYLE" &&
        child.id !== FRAME_ID,
    );

    if (children.length === 0) {
      return document.body.textContent || "";
    }

    if (children.length === 1 && children[0].tagName === "PRE") {
      return children[0].innerText || children[0].textContent || "";
    }

    return "";
  }
})();
