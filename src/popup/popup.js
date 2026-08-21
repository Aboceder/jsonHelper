(() => {
  var HTML = window.JSONHelper;

  var input = document.getElementById("jsonInput");
  var output = document.getElementById("jsonOutput");
  var message = document.getElementById("message");

  document.getElementById("formatButton").addEventListener("click", () => {
    // 抛出由 runJsonOperation 内部的 try/catch 统一处理。
    // pi-lens-ignore: unchecked-throwing-call-js
    runJsonOperation(
      (text) => JSON.stringify(JSON.parse(text), null, 2),
      "已格式化 JSON",
    );
  });

  document.getElementById("minifyButton").addEventListener("click", () => {
    // 抛出由 runJsonOperation 内部的 try/catch 统一处理。
    // pi-lens-ignore: unchecked-throwing-call-js
    runJsonOperation((text) => JSON.stringify(JSON.parse(text)), "已压缩 JSON");
  });

  document.getElementById("escapeButton").addEventListener("click", () => {
    try {
      var result = HTML.parseEscapedInput(input.value);
      output.textContent = result;
      setMessage("已解析转义内容", false);
    } catch (error) {
      setMessage(error.message || "解析失败", true);
    }
  });

  document.getElementById("copyButton").addEventListener("click", () => {
    HTML.copyText(output.textContent || "").then((copied) => {
      if (copied) {
        setMessage("已复制结果", false);
      }
    });
  });

  document.getElementById("clearButton").addEventListener("click", () => {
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

  function setMessage(text, isError) {
    message.textContent = text;
    message.classList.toggle("is-error", Boolean(isError));
  }
})();
