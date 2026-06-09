// ── Keyboard shortcut: Alt+Shift+R opens the video remote ────────────────────
chrome.commands.onCommand.addListener((command) => {
  if (command === "open_remote") {
    chrome.windows.create({
      url: chrome.runtime.getURL("remote_popup.html"),
      type: "popup",
      width: 300,
      height: 520
    });
  }
});

// ── 3. Close script-opened popup tabs — NO RELOAD of opener ──────────────────
chrome.tabs.onCreated.addListener((tab) => {
  if (tab.openerTabId === undefined) return;

  const url = tab.pendingUrl || tab.url || "";

  // Act immediately if we already know the URL (pendingUrl is set synchronously)
  if (url && (url === "about:blank" || url === "" || isSuspicious(url))) {
    chrome.tabs.remove(tab.id);
    logEntry("popup-blocked", url || "(blank popup)");
    return;
    // ↑ NO reload of opener — reloading causes the page flicker you noticed
  }

  // pendingUrl wasn't available yet (rare) — minimal fallback delay
  setTimeout(() => {
    chrome.tabs.get(tab.id, (updatedTab) => {
      if (chrome.runtime.lastError) return;
      const finalUrl = updatedTab.pendingUrl || updatedTab.url || "";
      if (!finalUrl || finalUrl === "about:blank" || isSuspicious(finalUrl)) {
        chrome.tabs.remove(tab.id, () => {
          logEntry("popup-blocked", finalUrl || "(blank popup)");
          // No reload here either
        });
      }
    });
  }, 0);  // 0ms instead of 300ms — next tick, before paint
});

// ── 4. Close script-opened popup windows — synchronous, no reload ────────────
chrome.windows.onCreated.addListener((win) => {
  if (win.type !== "popup") return;

  chrome.tabs.query({ windowId: win.id }, (tabs) => {
    for (const tab of tabs) {
      const url = tab.pendingUrl || tab.url || "";
      if (!url || url === "about:blank" || isSuspicious(url)) {
        chrome.windows.remove(win.id);
        logEntry("popup-window-blocked", url || "(blank)");
        // ↑ No reload of the triggering tab — that was causing your page reloads
        return;
      }
    }
  });
});

// ── Pattern-based redirect blocking ──────────────────────────────────────────
// These URL path patterns appear across MANY rotating domains (v2006.com,
// u-tk.com, wvdme.com, 073m.com, etc). Blocking the path is more reliable
// than chasing individual domain names.
const suspiciousPatterns = [
  /\/afu\.php/,            // catches v2006.com/afu.php, u-tk.com/afu.php, etc.
  /\/link2\?/,             // catches v2006.com/link2?var=... and similar
  /revcontent\.biz/,
  /revcontent\.com\/i\//,  // revcontent ad impression URLs
];

// Known bad domains (for cases where the path isn't distinctive enough)
const suspiciousDomains = [
  "v2006.com", "u-tk.com", "wvdme.com", "073m.com",

  // URL shorteners / redirect chains
  "bit.ly", "tinyurl.com", "adf.ly", "shorte.st", "ouo.io",
  "linkvertise.com", "exe.io", "bc.vc", "sh.st", "fumacrom.com",
  "shrink.me", "earnow.online", "gplinks.in", "clk.sh",
  "zerodrifts.com",
  "rostelshute.shop",
  "yh.rostelshute.shop",

  // Aggressive ad/pop networks
  "popads.net", "popcash.net", "propellerads.com", "adsterra.com",
  "yllix.com", "hilltopads.net", "exoclick.com", "juicyads.com",
  "trafficjunky.net", "trafficholder.com", "monetag.com",
  "fuckingfast.net", "1rx.io"
];

function isSuspicious(url) {
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname;

    // Check domain list
    if (suspiciousDomains.some(d => hostname === d || hostname.endsWith("." + d))) {
      return true;
    }

    // Check path/url patterns (catches rotating domains that share the same script)
    if (suspiciousPatterns.some(pattern => pattern.test(url))) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

// ── Logging helper ────────────────────────────────────────────────────────────
function logEntry(type, url) {
  chrome.storage.local.get(["logs", "stats"], (data) => {
    const logs = data.logs || [];
    const stats = data.stats || { redirect: 0, popup: 0, adRequest: 0 };

    if (logs.length >= 200) logs.shift();
    logs.push({ type, url, time: new Date().toLocaleTimeString() });

    if (type === "redirect") stats.redirect++;
    else if (type.startsWith("popup")) stats.popup++;
    else if (type === "adRequest") stats.adRequest++;

    chrome.storage.local.set({ logs, stats });
  });
}

// ── 1. Count DNR (declarativeNetRequest) blocks ───────────────────────────────
if (chrome.declarativeNetRequest.onRuleMatchedDebug) {
  chrome.declarativeNetRequest.onRuleMatchedDebug.addListener((info) => {
    logEntry("adRequest", info.request.url);
  });
}

// ── 2. Block tab-level redirects — CLOSE THE TAB, no warning page ────────────
const handledTabs = new Set(); // prevents double-firing on same tab

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo.url) return;
  if (!isSuspicious(changeInfo.url)) return;
  if (handledTabs.has(tabId)) return;

  handledTabs.add(tabId);
  setTimeout(() => handledTabs.delete(tabId), 2000); // cleanup after 2s

  console.warn("CyberGuard: blocked redirect →", changeInfo.url);
  logEntry("redirect", changeInfo.url);

  // How many tabs are in this window?
  chrome.tabs.query({ windowId: tab.windowId }, (tabs) => {
    if (chrome.runtime.lastError) return;

    if (tabs.length > 1) {
      // More than one tab: just close this one cleanly
      chrome.tabs.remove(tabId);
    } else {
      // Only tab in window: navigate back or go to new tab page
      // (closing would shut the whole window)
      chrome.tabs.goBack(tabId, () => {
        if (chrome.runtime.lastError) {
          // No history to go back to — open new tab page instead
          chrome.tabs.update(tabId, { url: "chrome://newtab" });
        }
      });
    }
  });
});

// ── 3. Close script-opened popup tabs & reload the opener ─────────────────────
chrome.tabs.onCreated.addListener((tab) => {
  if (tab.openerTabId === undefined) return;

  const openerTabId = tab.openerTabId;

  setTimeout(() => {
    chrome.tabs.get(tab.id, (updatedTab) => {
      if (chrome.runtime.lastError) return;
      const url = updatedTab.pendingUrl || updatedTab.url || "";

      const shouldBlock = url === "about:blank" || url === "" || isSuspicious(url);
      if (!shouldBlock) return;

      // Close the popup tab
      chrome.tabs.remove(tab.id, () => {
        logEntry("popup-blocked", url || "(blank popup)");

        // Reload the page that opened the popup — this dismisses overlay ads
        chrome.tabs.reload(openerTabId);
      });
    });
  }, 300);
});

// ── 4. Close script-opened popup windows & reload the triggering tab ──────────
chrome.windows.onCreated.addListener((win) => {
  if (win.type !== "popup") return;

  chrome.tabs.query({ windowId: win.id }, (tabs) => {
    for (const tab of tabs) {
      const url = tab.pendingUrl || tab.url || "";
      if (!url || url === "about:blank" || isSuspicious(url)) {
        chrome.windows.remove(win.id);
        logEntry("popup-window-blocked", url || "(blank)");

        // Find the focused non-popup window and reload its active tab
        chrome.windows.getLastFocused({ populate: true }, (focusedWin) => {
          if (chrome.runtime.lastError || !focusedWin) return;
          const activeTab = focusedWin.tabs.find(t => t.active);
          if (activeTab) chrome.tabs.reload(activeTab.id);
        });
        return;
      }
    }
  });
});