// CyberGuard Background Service Worker — v2.1
// MV3-compatible: uses DNR + webNavigation only (no webRequest blocking)

// ── Suspicious domain & pattern lists ────────────────────────────────────────
const suspiciousPatterns = [
  /\/afu\.php/,
  /\/link2\?/,
  /\/pop(?:up|under|ad)/i,
  /\?pop=1/i,
  /(?:click|redirect)\?.*?(?:url|link|to)=/i,
  /(?:go|click)\.php\?/i,
  /\/adserver\//i,
  /revcontent\.biz/,
  /revcontent\.com\/i\//,
  /[?&](?:tid|pid|clickid|subid)=[a-f0-9]{16,}/i,
  /\/(?:track|impression|view)\//i,
  /\/sbx\/c\//,
  /limited-deal\.html/,
  /[?&]an=gn&cid=/,
];

const suspiciousDomains = [
  "v2006.com", "u-tk.com", "wvdme.com", "073m.com",
  "zerodrifts.com", "rostelshute.shop",
  "bit.ly", "tinyurl.com", "adf.ly", "shorte.st", "ouo.io",
  "linkvertise.com", "exe.io", "bc.vc", "sh.st", "fumacrom.com",
  "shrink.me", "earnow.online", "gplinks.in", "clk.sh",
  "popads.net", "popcash.net", "propellerads.com", "adsterra.com",
  "yllix.com", "hilltopads.net", "exoclick.com", "juicyads.com",
  "trafficjunky.net", "trafficholder.com", "monetag.com",
  "fuckingfast.net", "1rx.io",
];

// Domains we should NEVER navigate-block (would break normal browsing)
const safeDomains = [
  "google.com", "youtube.com", "netflix.com", "twitch.tv", "vimeo.com",
  "amazon.com", "reddit.com", "twitter.com", "x.com", "github.com",
  "wikipedia.org", "cloudflare.com", "discord.com", "spotify.com",
];

function isSuspicious(url) {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname;

    // Never block safe domains
    if (safeDomains.some(d => hostname === d || hostname.endsWith("." + d))) {
      return false;
    }

    // Block known bad domains
    if (suspiciousDomains.some(d => hostname === d || hostname.endsWith("." + d))) {
      return true;
    }

    // Block by URL pattern
    if (suspiciousPatterns.some(p => p.test(url))) {
      return true;
    }

    // Block bare IP addresses (not localhost)
    if (/^https?:\/\/(?!127\.|192\.168\.|10\.|172\.)(?:\d{1,3}\.){3}\d{1,3}/.test(url)) {
      return true;
    }

    // Block random-looking subdomains on suspicious TLDs
    const suspiciousTLDs = ['.top', '.xyz', '.club', '.online', '.site', '.win', '.shop'];
    if (suspiciousTLDs.some(tld => hostname.endsWith(tld))) {
      if (/[0-9a-z]{8,}\./i.test(hostname)) return true;
    }

    return false;
  } catch {
    return false;
  }
}

// ── Learned pattern system ────────────────────────────────────────────────────
const LEARN_THRESHOLD = 3;
let learnedPatterns = new Set();
let patternHits = new Map();

function learnPattern(url) {
  const candidates = [
    url.match(/[?&]([a-z]{2,8})=([a-f0-9]{16,})/i),
    url.match(/\/go(?:[0-9]+)\//i),
    url.match(/\/click(?:[0-9]+)\//i),
  ];
  for (const m of candidates) {
    if (!m) continue;
    const hit = m[0];
    if (hit.length < 6 || hit.length > 40) continue;
    const hits = (patternHits.get(hit) || 0) + 1;
    patternHits.set(hit, hits);
    if (hits >= LEARN_THRESHOLD && !learnedPatterns.has(hit)) {
      learnedPatterns.add(hit);
      const escaped = hit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      suspiciousPatterns.push(new RegExp(escaped, 'i'));
      saveLearnedPatterns();
    }
  }
}

function saveLearnedPatterns() {
  chrome.storage.local.set({
    learnedPatterns: Array.from(learnedPatterns),
    patternHits: Object.fromEntries(patternHits),
  });
}

function loadLearnedPatterns() {
  chrome.storage.local.get(["learnedPatterns", "patternHits"], (data) => {
    if (data.learnedPatterns) {
      learnedPatterns = new Set(data.learnedPatterns);
      for (const p of learnedPatterns) {
        const escaped = p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        suspiciousPatterns.push(new RegExp(escaped, 'i'));
      }
    }
    if (data.patternHits) {
      patternHits = new Map(Object.entries(data.patternHits));
    }
  });
}

// ── webNavigation: catch redirects BEFORE the page commits ───────────────────
// onBeforeNavigate fires early enough to abort by navigating away immediately.
// It can't return {cancel:true} in MV3, but updating the tab URL synchronously
// beats the navigation because the committed URL hasn't changed yet.

const handledNavs = new Map(); // tabId → timestamp, prevents double-firing

chrome.webNavigation.onBeforeNavigate.addListener((details) => {
  // Only act on top-level (main frame) navigations
  if (details.frameId !== 0) return;

  const url = details.url;
  if (!isSuspicious(url)) return;

  // Debounce: ignore if we already handled this tab within 500ms
  const now = Date.now();
  const last = handledNavs.get(details.tabId) || 0;
  if (now - last < 500) return;
  handledNavs.set(details.tabId, now);

  learnPattern(url);
  logEntry("redirect", url);
  console.warn("CyberGuard: blocked navigation →", url);

  // Immediately navigate away — this races against (and wins over) the
  // pending navigation because we update before it commits.
  chrome.tabs.goBack(details.tabId, () => {
    if (chrome.runtime.lastError) {
      // No history: send to new tab page instead of leaving a blank/ad page
      chrome.tabs.update(details.tabId, { url: "chrome://newtab" });
    }
  });
}, { url: [{ schemes: ["http", "https"] }] });

// ── webNavigation: also catch committed navigations that slipped through ──────
// onCommitted fires after the page starts loading. If something bypassed
// onBeforeNavigate (e.g. JS redirect after page load), catch it here.
chrome.webNavigation.onCommitted.addListener((details) => {
  if (details.frameId !== 0) return;
  if (!isSuspicious(details.url)) return;

  const now = Date.now();
  const last = handledNavs.get(details.tabId) || 0;
  if (now - last < 500) return;
  handledNavs.set(details.tabId, now);

  learnPattern(details.url);
  logEntry("redirect", details.url);
  console.warn("CyberGuard: blocked committed navigation →", details.url);

  chrome.tabs.goBack(details.tabId, () => {
    if (chrome.runtime.lastError) {
      chrome.tabs.update(details.tabId, { url: "chrome://newtab" });
    }
  });
}, { url: [{ schemes: ["http", "https"] }] });

// ── tabs.onUpdated: belt-and-suspenders fallback ──────────────────────────────
// Catches JS-driven location.href changes that webNavigation may miss.
const handledTabs = new Set();

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (!changeInfo.url) return;
  if (!isSuspicious(changeInfo.url)) return;
  if (handledTabs.has(tabId)) return;

  handledTabs.add(tabId);
  setTimeout(() => handledTabs.delete(tabId), 1000);

  learnPattern(changeInfo.url);
  logEntry("redirect", changeInfo.url);
  console.warn("CyberGuard: blocked tab redirect →", changeInfo.url);

  chrome.tabs.goBack(tabId, () => {
    if (chrome.runtime.lastError) {
      chrome.tabs.update(tabId, { url: "chrome://newtab" });
    }
  });
});

// ── Popup tab blocking — zero delay, no opener reload ────────────────────────
chrome.tabs.onCreated.addListener((tab) => {
  // Only intercept script-opened tabs (they have an openerTabId)
  if (tab.openerTabId === undefined) return;

  const url = tab.pendingUrl || tab.url || "";

  // Act immediately if URL is already known
  if (!url || url === "about:blank" || isSuspicious(url)) {
    chrome.tabs.remove(tab.id);
    logEntry("popup-blocked", url || "(blank popup)");
    return;
  }

  // Short fallback for tabs where pendingUrl wasn't populated yet
  setTimeout(() => {
    chrome.tabs.get(tab.id, (updated) => {
      if (chrome.runtime.lastError) return; // already closed
      const finalUrl = updated.pendingUrl || updated.url || "";
      if (!finalUrl || finalUrl === "about:blank" || isSuspicious(finalUrl)) {
        chrome.tabs.remove(tab.id);
        logEntry("popup-blocked", finalUrl || "(blank popup)");
        // No reload of opener — that was causing unnecessary page reloads
      }
    });
  }, 0); // 0ms = next microtask, before browser paints the tab
});

// ── Popup window blocking ─────────────────────────────────────────────────────
chrome.windows.onCreated.addListener((win) => {
  if (win.type !== "popup") return;

  chrome.tabs.query({ windowId: win.id }, (tabs) => {
    for (const tab of tabs) {
      const url = tab.pendingUrl || tab.url || "";
      if (!url || url === "about:blank" || isSuspicious(url)) {
        chrome.windows.remove(win.id);
        logEntry("popup-window-blocked", url || "(blank)");
        // No reload of triggering tab
        return;
      }
    }
  });
});

// ── DNR debug logging ─────────────────────────────────────────────────────────
if (chrome.declarativeNetRequest?.onRuleMatchedDebug) {
  chrome.declarativeNetRequest.onRuleMatchedDebug.addListener((info) => {
    logEntry("adRequest", info.request.url);
  });
}

// ── Logging ───────────────────────────────────────────────────────────────────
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

// ── Keyboard shortcut ─────────────────────────────────────────────────────────
chrome.commands.onCommand.addListener((command) => {
  if (command === "open_remote") {
    chrome.windows.create({
      url: chrome.runtime.getURL("remote_popup.html"),
      type: "popup",
      width: 300,
      height: 520,
    });
  }
});

// ── Cleanup learned patterns hourly ──────────────────────────────────────────
setInterval(() => {
  for (const [pattern, hits] of patternHits.entries()) {
    if (hits < LEARN_THRESHOLD) patternHits.delete(pattern);
  }
  saveLearnedPatterns();
}, 3_600_000);

loadLearnedPatterns();
console.log("CyberGuard v2.1 started");