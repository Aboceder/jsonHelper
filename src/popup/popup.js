(function () {
  "use strict";

  var input = document.getElementById("jsonInput");
  var output = document.getElementById("jsonOutput");
  var message = document.getElementById("message");

  document.getElementById("formatButton").addEventListener("click", function () {
    runJsonOperation(function (text) {
      return JSON.stringify(JSON.parse(text), null, 2);
    }, "已格式化 JSON");
  });

  document.getElementById("minifyButton").addEventListener("click", function () {
    runJsonOperation(function (text) {
      return JSON.stringify(JSON.parse(text));
    }, "已压缩 JSON");
  });

  document.getElementById("escapeButton").addEventListener("click", function () {
    try {
      var result = parseEscapedInput(input.value);
      output.textContent = result;
      setMessage("已解析转义内容", false);
    } catch (error) {
      setMessage(error.message || "解析失败", true);
    }
  });

  document.getElementById("copyButton").addEventListener("click", function () {
    copyText(output.textContent || "").then(function (copied) {
      if (copied) {
        setMessage("已复制结果", false);
      }
    });
  });

  document.getElementById("clearButton").addEventListener("click", function () {
    input.value = "";
    output.textContent = "";
    setMessage("", false);
    input.focus();
  });

  function runJsonOperation(operation, successMessage) {
    try {
      output.textContent = operation(input.value.trim());
      setMessage(successMessage, false);
    } catch (error) {
      setMessage(error.message || "不是合法 JSON", true);
    }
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

  function decodeEscapedString(value) {
    // 利用 JSON 字符串解析规则处理转义，不使用 eval。
    var wrapped = '"' + value
      .replace(/"/g, '\\"')
      .replace(/\n/g, "\\n")
      .replace(/\r/g, "\\r")
      .replace(/\t/g, "\\t") + '"';
    return JSON.parse(wrapped);
  }

  function tryParseJson(text) {
    if (!text) {
      return { ok: false, value: null };
    }

    var first = text[0];
    var mayBeJson =
      first === "{" ||
      first === "[" ||
      first === '"' ||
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

  function setMessage(text, isError) {
    message.textContent = text;
    message.classList.toggle("is-error", Boolean(isError));
  }

  function copyText(text) {
    if (!text) {
      setMessage("没有可复制的内容", true);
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
    var textarea = document.createElement("textarea");
    textarea.value = text;
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    textarea.remove();
    return Promise.resolve();
  }
})();
