chrome.action.onClicked.addListener(function () {
  chrome.tabs.create({
    url: chrome.runtime.getURL("src/workbench/workbench.html"),
  });
});

chrome.webNavigation.onCompleted.addListener(function (details) {
  if (details.frameId !== 0 || !canInjectIntoUrl(details.url)) {
    return;
  }

  chrome.scripting.insertCSS(
    {
      target: { tabId: details.tabId },
      files: ["src/styles/json-viewer.css"],
    },
    function () {
      // 受限页面不能注入，忽略即可。
      ignoreRuntimeError();
    },
  );

  chrome.scripting.executeScript(
    {
      target: { tabId: details.tabId },
      files: ["src/shared/json-helper-core.js", "src/content/json-viewer.js"],
    },
    function () {
      // 受限页面不能注入,忽略即可。
      ignoreRuntimeError();
    },
  );
});

function canInjectIntoUrl(url) {
  return /^(https?|file):\/\//.test(url || "");
}

function ignoreRuntimeError() {
  if (chrome.runtime.lastError) {
    return;
  }
}
