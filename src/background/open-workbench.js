var PENDING_JSON_KEY = "jsonHelperPending";
var WORKBENCH_TAB_KEY = "jsonHelperWorkbenchTab";
var HELPER_PAGE = "src/workbench/workbench.html";

chrome.action.onClicked.addListener(function (tab) {
  collectPageJson(tab, function (payload) {
    storePendingJson(payload, openWorkbench);
  });
});

// 复用上次打开的 workbench 标签页：连点图标不再刷出一排新 tab。
function openWorkbench() {
  var url = chrome.runtime.getURL(HELPER_PAGE);

  sessionGet(WORKBENCH_TAB_KEY, function (tabId) {
    if (!tabId) {
      createWorkbenchTab(url);
      return;
    }

    chrome.tabs.get(tabId, function (tab) {
      if (chrome.runtime.lastError || !tab) {
        createWorkbenchTab(url);
        return;
      }

      chrome.tabs.update(tabId, { url: url, active: true }, function () {
        ignoreRuntimeError();
        chrome.windows.update(tab.windowId, { focused: true }, function () {
          ignoreRuntimeError();
        });
      });
    });
  });
}

function createWorkbenchTab(url) {
  chrome.tabs.create({ url: url }, function (tab) {
    ignoreRuntimeError();
    if (!tab || !tab.id) {
      return;
    }

    var next = {};
    next[WORKBENCH_TAB_KEY] = tab.id;
    sessionSet(next);
  });
}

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
  if (!hasSessionStorage()) {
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

function hasSessionStorage() {
  return Boolean(chrome.storage && chrome.storage.session);
}

function sessionGet(key, callback) {
  if (!hasSessionStorage()) {
    callback(null);
    return;
  }

  chrome.storage.session.get(key, function (result) {
    ignoreRuntimeError();
    callback((result && result[key]) || null);
  });
}

function sessionSet(payload) {
  if (!hasSessionStorage()) {
    return;
  }

  chrome.storage.session.set(payload, function () {
    ignoreRuntimeError();
  });
}

function ignoreRuntimeError() {
  if (chrome.runtime.lastError) {
    return;
  }
}
