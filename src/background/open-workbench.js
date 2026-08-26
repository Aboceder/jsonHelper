var PENDING_JSON_KEY = "jsonHelperPending";
var HELPER_PAGE = "src/workbench/workbench.html";

chrome.action.onClicked.addListener(function (tab) {
  collectPageJson(tab, function (payload) {
    storePendingJson(payload, function () {
      chrome.tabs.create({
        url: chrome.runtime.getURL(HELPER_PAGE),
      });
    });
  });
});

function collectPageJson(tab, callback) {
  if (!tab || !tab.id) {
    callback(null);
    return;
  }

  chrome.tabs.sendMessage(
    tab.id,
    { type: "json-helper-extract" },
    function (response) {
      ignoreRuntimeError();
      if (response && response.json) {
        callback({
          text: String(response.json),
          sourceUrl: response.url || tab.url || "",
        });
        return;
      }

      callback(null);
    },
  );
}

function storePendingJson(payload, callback) {
  if (!chrome.storage || !chrome.storage.session) {
    callback();
    return;
  }

  if (!payload) {
    chrome.storage.session.remove(PENDING_JSON_KEY, function () {
      ignoreRuntimeError();
      callback();
    });
    return;
  }

  var next = {};
  next[PENDING_JSON_KEY] = payload;
  chrome.storage.session.set(next, function () {
    ignoreRuntimeError();
    callback();
  });
}

function ignoreRuntimeError() {
  if (chrome.runtime.lastError) {
    return;
  }
}
