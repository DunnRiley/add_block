// content_script.js — CyberGuard v2.2
(function () {
  if (window.__cgLoaded) return;
  window.__cgLoaded = true;

  // ── Config ────────────────────────────────────────────────────────────────
  const SAFE_HOSTS = [
    "youtube.com", "youtu.be", "netflix.com", "twitch.tv", "vimeo.com",
    "hulu.com", "disneyplus.com", "max.com", "primevideo.com", "peacocktv.com",
  ];
  const onSafeSite = SAFE_HOSTS.some(h => (location.hostname === h || location.hostname.endsWith("." + h)));

  const SAFE_TAGS = new Set([
    "VIDEO","IFRAME","BUTTON","INPUT","A","SELECT","TEXTAREA",
    "NAV","HEADER","FOOTER","MAIN","BODY","HTML","FORM","LABEL",
    "SCRIPT","STYLE","CANVAS","AUDIO",
  ]);

  const BAD_URL_RE = /pop(?:up|under|ad)|clickthru|(?:go|click)\.php|(?:v2006|u-tk|wvdme|073m)\.com/i;

  // ── 2. Core overlay detector ──────────────────────────────────────────────
  // Returns true if el looks like an injected ad overlay.
  // Called from both the MutationObserver (on new nodes) and the sweep.
  function isAdOverlay(el, { requireLargeViewport = false } = {}) {
    if (!el || !el.isConnected) return false;
    if (el === document.body || el === document.documentElement) return false;
    if (onSafeSite || location.protocol === "file:") return false;

    // Invisible full-screen link or frame: a classic click trap
    if (el.tagName === "A" || el.tagName === "IFRAME") {
      const s = getComputedStyle(el), r = el.getBoundingClientRect();
      return (s.position === "fixed" || s.position === "absolute") &&
        parseFloat(s.opacity) < 0.1 && parseInt(s.zIndex) > 50 &&
        r.width > innerWidth * 0.8 && r.height > innerHeight * 0.8;
    }
    if (SAFE_TAGS.has(el.tagName)) return false;

    const cls = (el.className || "").toString();
    const id  = el.id || "";

    // ── Fast keyword path (no layout cost) ───────────────────────────────
    // Matches class/id names that are unambiguously ad overlays
    if (/\b(?:advert(?:isement)?|ad-overlay|ad-popup|adframe|ad-wrap|adsense-overlay)\b/i.test(cls + id)) {
      return true;
    }

    // ── Gate on inline style (avoids getComputedStyle on every node) ──────
    const styleAttr = el.getAttribute("style") || "";
    const hasFixedInStyle =
      styleAttr.includes("position:fixed") ||
      styleAttr.includes("position: fixed") ||
      styleAttr.includes("position:absolute") ||
      styleAttr.includes("position: absolute");
    const hasHighZInStyle = (parseInt(el.style?.zIndex) || 0) > 50;

    if (!hasFixedInStyle && !hasHighZInStyle) return false;

    // ── Full computed-style check ─────────────────────────────────────────
    let style, rect;
    try {
      style = window.getComputedStyle(el);
      rect  = el.getBoundingClientRect();
    } catch {
      return false;
    }

    const pos = style.position;
    if (pos !== "fixed" && pos !== "absolute") return false;

    const zIndex = parseInt(style.zIndex) || 0;
    if (zIndex <= 50) return false;

    // Size gate — observer uses 30% threshold, sweep uses 50% to be safer
    const minCoverage = requireLargeViewport ? 0.5 : 0.3;
    const coversScreen =
      rect.width  > window.innerWidth  * minCoverage &&
      rect.height > window.innerHeight * minCoverage;
    if (!coversScreen) return false;

    // Transparent / invisible click-trap
    const bg = style.backgroundColor;
    const isTransparent =
      style.opacity === "0" ||
      style.visibility === "hidden" ||
      bg === "transparent" ||
      bg === "rgba(0, 0, 0, 0)";

    // Has ad-specific markup
    const hasAdMarkup =
      el.hasAttribute("onclick") ||
      el.dataset?.ad != null ||
      el.dataset?.googleQueryId != null ||
      Array.from(el.querySelectorAll("iframe")).some(f => BAD_URL_RE.test(f.src || ""));

    // Empty overlays (no real content — just a click-blocking div)
    const hasNoContent =
      el.querySelectorAll("video,img,iframe,p,h1,h2,h3,span,button").length === 0;

    return isTransparent || hasAdMarkup || (hasNoContent && zIndex > 500);
  }

  // ── 3. Click handler — last-resort removal on click ──────────────────────
  document.addEventListener("click", (e) => {
    if (onSafeSite) return;
    let el = e.target;
    let depth = 0;
    while (el && el !== document.body && depth < 15) {
      if (isAdOverlay(el)) {
        e.stopPropagation();
        e.preventDefault();
        el.remove();
        return;
      }
      el = el.parentElement;
      depth++;
    }
  }, true);

  // ── 4. MutationObserver — catches overlays the instant they're injected ──
  // This is the PRIMARY removal mechanism. By acting in the same microtask
  // batch as the DOM insertion, the overlay is removed before the browser
  // gets a chance to paint it — so the user never sees it.
  function startObserver() {
    if (!document.body) return;

    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;

          // Check the node itself
          if (isAdOverlay(node)) {
            node.remove();
            return; // removed — no point checking children
          }

          // Check immediate children only (deep subtree search is expensive
          // and ad injectors always put the overlay at or near the root)
          for (const child of node.children) {
            if (isAdOverlay(child)) {
              child.remove();
              break;
            }
          }
        }
      }
    });

    observer.observe(document.body, { childList: true, subtree: true });
  }

  // ── 5. Sweep — catches overlays already in the HTML at load time ──────────
  // Runs only 3 times (at DOMContentLoaded, 800ms, 2500ms), then stops.
  // Uses requireLargeViewport:true to be more conservative than the observer.
  let sweepCount = 0;

  function sweep() {
    if (onSafeSite) return;
    sweepCount++;

    const candidates = document.querySelectorAll(
      "div[style*='position:fixed'],div[style*='position: fixed']," +
      "div[style*='position:absolute'],div[style*='position: absolute']"
    );

    for (const el of candidates) {
      if (isAdOverlay(el, { requireLargeViewport: true })) {
        el.remove();
        // No console.warn here — silent removal, no log spam
      }
    }
  }

  // ── 6. Init ───────────────────────────────────────────────────────────────
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      startObserver();
      sweep();
    });
  } else {
    startObserver();
    sweep();
  }

  setTimeout(sweep,  800);
  setTimeout(sweep, 2500);

})();