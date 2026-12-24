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

// Sites you trust. You can also add them with the button in the popup.
let allowlist = [];
chrome.storage.local.get("allowlist", d => { allowlist = d.allowlist || []; });
chrome.storage.onChanged.addListener(c => {
  if (c.allowlist) allowlist = c.allowlist.newValue || [];
});

const matches = (host, list) => list.some(d => host === d || host.endsWith("." + d));
const hostOf = url => { try { return new URL(url).hostname; } catch { return ""; } };

// Your own pages: local files and your home network
function isMyHub(url) {
  if (!url) return false;
  if (url.startsWith("file:")) return true;
  return /^(localhost|127(\.\d+){3}|192\.168(\.\d+){2}|10(\.\d+){3})$/.test(hostOf(url));
}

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

    if (matches(hostname, allowlist)) return false;

    // Block by URL pattern
    if (suspiciousPatterns.some(p => p.test(url))) {
      return true;
    }

    // Block bare IP addresses (not localhost)
    if (/^https?:\/\/(?!127\.|192\.168\.|10\.|172\.(?:1[6-9]|2\d|3[01])\.)(?:\d{1,3}\.){3}\d{1,3}/.test(url)) {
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

// ── Navigation blocking: one listener, shows blocked.html ────────────────────
chrome.webNavigation.onBeforeNavigate.addListener(({ frameId, tabId, url }) => {
  if (frameId !== 0 || !isSuspicious(url)) return;
  logEntry("redirect", url);
  chrome.tabs.update(tabId, {
    url: chrome.runtime.getURL("blocked.html") + "?url=" + encodeURIComponent(url),
  });
}, { url: [{ schemes: ["http", "https"] }] });

// ── New tabs and windows opened by a page ────────────────────────────────────
function allowNewTab(fromUrl, toUrl) {
  if (isSuspicious(toUrl)) return false;
  if (isMyHub(fromUrl)) return true;              // links on your own site
  const from = hostOf(fromUrl), to = hostOf(toUrl);
  if (!to) return false;                          // about:blank popups
  if (matches(to, allowlist) || matches(to, safeDomains)) return true;
  return matches(to, [from]) || matches(from, [to]); // same site
}

chrome.webNavigation.onCreatedNavigationTarget.addListener(({ sourceTabId, tabId, url }) => {
  chrome.tabs.get(sourceTabId, source => {
    if (chrome.runtime.lastError || allowNewTab(source.url, url)) return;
    chrome.tabs.remove(tabId, () => void chrome.runtime.lastError);
    logEntry("popup-blocked", url || "(blank popup)");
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

console.log("CyberGuard v2.1 started");