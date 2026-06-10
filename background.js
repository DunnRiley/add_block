// CyberGuard Enhanced Background Service Worker
// v2.0 - Advanced redirect & popup blocking

// ── Configuration ────────────────────────────────────────────────────────────
const LEARN_THRESHOLD = 3;
const CLEANUP_INTERVAL = 3600000; // 1 hour
let learnedPatterns = new Set();
let patternHits = new Map();

// ── Enhanced suspicious pattern detection ──────────────────────────────────
const suspiciousPatterns = [
  // Path-based patterns
  /\/afu\.php/,
  /\/link2\?/,
  /\/pop(?:up|under|ad)/i,
  /\?pop=1/i,
  /(?:click|redirect)\?.*?(?:url|link|to)=/i,
  /(?:go|click)\.php\?/i,
  /\/adserver\//i,
  /\/banner\//i,
  /(?:rotator|rotation)\.php/i,
  
  // Ad networks
  /revcontent\.biz/,
  /revcontent\.com\/i\//,
  
  // Tracking patterns
  /[?&](?:tid|pid|clickid|subid)=[a-f0-9]{16,}/i,
  /\/(?:track|impression|view)\//i,
];

const suspiciousDomains = [
  // Known bad domains
  "v2006.com", "u-tk.com", "wvdme.com", "073m.com",
  "zerodrifts.com", "rostelshute.shop",
  
  // URL shorteners
  "bit.ly", "tinyurl.com", "adf.ly", "shorte.st", "ouo.io",
  "linkvertise.com", "exe.io", "bc.vc", "sh.st", "fumacrom.com",
  "shrink.me", "earnow.online", "gplinks.in", "clk.sh",
  
  // Aggressive ad networks
  "popads.net", "popcash.net", "propellerads.com", "adsterra.com",
  "yllix.com", "hilltopads.net", "exoclick.com", "juicyads.com",
  "trafficjunky.net", "trafficholder.com", "monetag.com",
  "fuckingfast.net", "1rx.io",
  
  // Malicious
  "doubleclick.net", "googlesyndication.com", "adnxs.com",
  "taboola.com", "outbrain.com", "rubiconproject.com",
  "pubmatic.com", "openx.net", "criteo.com", "media.net",
  "smartadserver.com",
];

// ── Learning system for new patterns ──────────────────────────────────────
function learnPattern(url) {
  // Extract potential patterns from blocked URLs
  const patterns = [
    url.match(/\/(?:[a-z0-9]{8,})\//i),
    url.match(/[?&](?:[a-z]+)=(?:[a-f0-9]{16,})/i),
    url.match(/\/go(?:[0-9]*)\//i),
    url.match(/\/click(?:[0-9]*)\//i),
    url.match(/\/(?:out|exit|leave)\//i),
    url.match(/\/(?:[a-z]{4,})\/(?:[0-9]{4,})\//i),
  ];
  
  for (const pattern of patterns) {
    if (pattern && pattern[0] && pattern[0].length > 5 && pattern[0].length < 30) {
      const hit = pattern[0];
      const hits = (patternHits.get(hit) || 0) + 1;
      patternHits.set(hit, hits);
      
      if (hits >= LEARN_THRESHOLD && !learnedPatterns.has(hit)) {
        learnedPatterns.add(hit);
        const escaped = hit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        suspiciousPatterns.push(new RegExp(escaped, 'i'));
        console.log("CyberGuard: learned new pattern →", hit);
        saveLearnedPatterns();
      }
    }
  }
}

function saveLearnedPatterns() {
  chrome.storage.local.set({
    learnedPatterns: Array.from(learnedPatterns),
    patternHits: Object.fromEntries(patternHits)
  });
}

function loadLearnedPatterns() {
  chrome.storage.local.get(["learnedPatterns", "patternHits"], (data) => {
    if (data.learnedPatterns) {
      learnedPatterns = new Set(data.learnedPatterns);
      for (const pattern of learnedPatterns) {
        const escaped = pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        if (!suspiciousPatterns.some(p => p.toString() === new RegExp(escaped).toString())) {
          suspiciousPatterns.push(new RegExp(escaped, 'i'));
        }
      }
    }
    if (data.patternHits) {
      patternHits = new Map(Object.entries(data.patternHits));
    }
  });
}

// ── Enhanced URL checking ─────────────────────────────────────────────────
function isSuspicious(url) {
  if (!url) return false;
  
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname;
    
    // Check domain list
    if (suspiciousDomains.some(d => hostname === d || hostname.endsWith("." + d))) {
      learnPattern(url);
      return true;
    }
    
    // Check path patterns
    if (suspiciousPatterns.some(pattern => pattern.test(url))) {
      learnPattern(url);
      return true;
    }
    
    // Check for suspicious TLDs
    const suspiciousTLDs = ['.top', '.xyz', '.club', '.online', '.site', '.win'];
    if (suspiciousTLDs.some(tld => hostname.endsWith(tld))) {
      const randomPattern = /[0-9a-z]{8,}\./i;
      if (randomPattern.test(hostname)) {
        learnPattern(url);
        return true;
      }
    }
    
    // Check for IP address URLs (often malicious)
    const ipPattern = /^https?:\/\/(?:\d{1,3}\.){3}\d{1,3}/;
    if (ipPattern.test(url)) {
      return true;
    }
    
    return false;
  } catch {
    return false;
  }
}

// ── Pre-emptive navigation blocking (catches redirects before they load) ──
const handledTabs = new Set();
const blockedNavigations = new Map();

chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  if (details.frameId !== 0) return;
  
  const url = details.url;
  if (!isSuspicious(url)) return;
  
  if (blockedNavigations.has(details.tabId)) {
    const lastBlock = blockedNavigations.get(details.tabId);
    if (Date.now() - lastBlock < 100) return;
  }
  
  blockedNavigations.set(details.tabId, Date.now());
  console.warn("CyberGuard: pre-emptively blocked navigation →", url);
  logEntry("redirect", url);
  
  // Block the navigation
  chrome.tabs.update(details.tabId, { url: "about:blank" }, () => {
    setTimeout(() => {
      chrome.tabs.goBack(details.tabId, () => {
        if (chrome.runtime.lastError) {
          chrome.tabs.update(details.tabId, { url: "chrome://newtab" });
        }
      });
    }, 10);
  });
  
  return { cancel: true };
}, { url: [{ schemes: ["http", "https"] }] });

// ── Response header inspection (catch server redirects) ───────────────────
chrome.webRequest.onHeadersReceived.addListener((details) => {
  if (details.frameId !== 0) return;
  
  // Check for Location redirect header
  const locationHeader = details.responseHeaders?.find(
    h => h.name.toLowerCase() === "location"
  );
  
  if (locationHeader && isSuspicious(locationHeader.value)) {
    logEntry("redirect", locationHeader.value);
    console.warn("CyberGuard: blocked server redirect →", locationHeader.value);
    return { redirectUrl: "about:blank" };
  }
  
  // Check for Refresh header (old-school meta refresh redirects)
  const refreshHeader = details.responseHeaders?.find(
    h => h.name.toLowerCase() === "refresh"
  );
  
  if (refreshHeader) {
    const match = refreshHeader.value.match(/url=(.+)/i);
    if (match && isSuspicious(match[1])) {
      logEntry("redirect", match[1]);
      return { redirectUrl: "about:blank" };
    }
  }
  
  return {};
}, {
  urls: ["<all_urls>"],
  types: ["main_frame", "sub_frame"]
}, ["blocking", "responseHeaders"]);

// ── Tab redirect blocking ─────────────────────────────────────────────────
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo.url) return;
  if (!isSuspicious(changeInfo.url)) return;
  if (handledTabs.has(tabId)) return;
  
  handledTabs.add(tabId);
  setTimeout(() => handledTabs.delete(tabId), 2000);
  
  console.warn("CyberGuard: blocked tab redirect →", changeInfo.url);
  logEntry("redirect", changeInfo.url);
  
  chrome.tabs.query({ windowId: tab.windowId }, (tabs) => {
    if (chrome.runtime.lastError) return;
    
    if (tabs.length > 1) {
      chrome.tabs.remove(tabId);
    } else {
      chrome.tabs.goBack(tabId, () => {
        if (chrome.runtime.lastError) {
          chrome.tabs.update(tabId, { url: "chrome://newtab" });
        }
      });
    }
  });
});

// ── Aggressive popup blocking ─────────────────────────────────────────────
chrome.tabs.onCreated.addListener((tab) => {
  if (tab.openerTabId === undefined) return;
  
  const openerTabId = tab.openerTabId;
  
  // Immediate check (synchronous)
  if (tab.pendingUrl === "about:blank" || tab.url === "about:blank") {
    chrome.tabs.remove(tab.id, () => {
      logEntry("popup-blocked", "(blank popup)");
      chrome.tabs.reload(openerTabId);
    });
    return;
  }
  
  // Delayed check for URLs that populate after creation
  setTimeout(() => {
    chrome.tabs.get(tab.id, (updatedTab) => {
      if (chrome.runtime.lastError) return;
      
      const url = updatedTab.pendingUrl || updatedTab.url || "";
      const shouldBlock = !url || url === "about:blank" || isSuspicious(url);
      
      if (shouldBlock) {
        chrome.tabs.remove(tab.id, () => {
          logEntry("popup-blocked", url || "(blank popup)");
          chrome.tabs.reload(openerTabId);
        });
      }
    });
  }, 50); // Reduced from 300ms to 50ms for faster blocking
});

// ── Popup window blocking ─────────────────────────────────────────────────
chrome.windows.onCreated.addListener((win) => {
  if (win.type !== "popup") return;
  
  chrome.tabs.query({ windowId: win.id }, (tabs) => {
    for (const tab of tabs) {
      const url = tab.pendingUrl || tab.url || "";
      
      if (!url || url === "about:blank" || isSuspicious(url)) {
        chrome.windows.remove(win.id);
        logEntry("popup-window-blocked", url || "(blank)");
        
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

// ── Popunder detection (windows that steal focus) ─────────────────────────
let lastFocusedWindow = null;
let focusChangeTimer = null;

chrome.windows.onFocusChanged.addListener((windowId) => {
  if (windowId === chrome.windows.WINDOW_ID_NONE) return;
  
  clearTimeout(focusChangeTimer);
  focusChangeTimer = setTimeout(() => {
    chrome.windows.get(windowId, { populate: true }, (win) => {
      if (chrome.runtime.lastError) return;
      
      // Check if this is a suspicious small popup window
      if (win.type === "popup" || (win.width && win.width < 600 && win.height < 500)) {
        win.tabs?.forEach(tab => {
          if (isSuspicious(tab.url || tab.pendingUrl || "")) {
            chrome.windows.remove(windowId);
            logEntry("popup-window-blocked", tab.url || "(suspicious popunder)");
          }
        });
      }
    });
  }, 100);
});

// ── DNR rule debugging ────────────────────────────────────────────────────
if (chrome.declarativeNetRequest.onRuleMatchedDebug) {
  chrome.declarativeNetRequest.onRuleMatchedDebug.addListener((info) => {
    logEntry("adRequest", info.request.url);
  });
}

// ── Periodic cleanup of learned patterns ──────────────────────────────────
setInterval(() => {
  // Keep only recent patterns (last 24 hours of hits)
  for (const [pattern, hits] of patternHits.entries()) {
    if (hits < LEARN_THRESHOLD) {
      patternHits.delete(pattern);
    }
  }
  saveLearnedPatterns();
}, CLEANUP_INTERVAL);

// ── Logging helper ────────────────────────────────────────────────────────
function logEntry(type, url) {
  chrome.storage.local.get(["logs", "stats"], (data) => {
    const logs = data.logs || [];
    const stats = data.stats || { redirect: 0, popup: 0, adRequest: 0 };
    
    if (logs.length >= 500) logs.shift();
    logs.push({ type, url, time: new Date().toLocaleTimeString() });
    
    if (type === "redirect") stats.redirect++;
    else if (type === "popup-blocked" || type === "popup-window-blocked") stats.popup++;
    else if (type === "adRequest") stats.adRequest++;
    
    chrome.storage.local.set({ logs, stats });
  });
}

// ── Keyboard shortcut ─────────────────────────────────────────────────────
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

// Load learned patterns on startup
loadLearnedPatterns();
console.log("CyberGuard background service worker started");