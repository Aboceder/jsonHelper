(function () {
  "use strict";

  var params = new URLSearchParams(window.location.search);
  var targetUrl = params.get("url") || "";
  var sourceUrl = document.getElementById("sourceUrl");
  var source = document.getElementById("json-helper-source");

  sourceUrl.textContent = targetUrl;

  if (!/^https?:\/\//.test(targetUrl)) {
    showError("缺少合法的 JSON 来源 URL。");
    return;
  }

  fetch(targetUrl, {
    credentials: "include",
    cache: "no-store",
    headers: {
      Accept:
        "application/json, text/json, application/*+json;q=0.9, */*;q=0.8",
    },
  })
    .then(function (response) {
      return response.text();
    })
    .then(function (text) {
      source.textContent = text.trim();
      source.hidden = false;
      loadJsonViewer();
    })
    .catch(function (error) {
      showError(error && error.message ? error.message : "加载 JSON 失败。");
    });

  function loadJsonViewer() {
    var script = document.createElement("script");
    script.src = "../content/json-viewer.js";
    document.body.appendChild(script);
  }
  function showError(message) {
    var title = document.querySelector(".auto-viewer-panel h1");
    title.textContent = "加载失败";
    sourceUrl.classList.add("auto-viewer-error");
    sourceUrl.textContent = message;
  }
})();
