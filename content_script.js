// content_script.js — injected into every page at document_start
(function () {

  // ── 1. Override window.open to suppress ad popups ───────────────────────
  const originalOpen = window.open;
  window.open = function (url, target, features) {
    if (!url || url === "about:blank" || url === "") {
      console.warn("CyberGuard: suppressed blank window.open()");
      return null;
    }
    return originalOpen.call(window, url, "_self", "");
  };

  // ── 2. Detect & dismiss ad overlays on click ─────────────────────────────
  // FIX: skip YouTube's own player elements immediately to avoid walking
  //      the whole ancestor chain on every click inside the video player.
  const SAFE_HOSTS = ["youtube.com", "youtu.be", "netflix.com", "twitch.tv"];
  const onSafeSite = SAFE_HOSTS.some(h => location.hostname.includes(h));

  // FIX: tags we should never remove
  const SAFE_TAGS = new Set(["VIDEO","IFRAME","BUTTON","INPUT","A","SELECT",
                              "TEXTAREA","NAV","HEADER","FOOTER","MAIN"]);

  function looksLikeAdOverlay(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    if (SAFE_TAGS.has(el.tagName)) return false;

    // FIX: cheap attribute-only check first — avoids triggering layout reflow.
    // Only call getComputedStyle / getBoundingClientRect if it passes these.
    const styleAttr = el.getAttribute("style") || "";
    const isLikelyFixed =
      styleAttr.includes("fixed") ||
      styleAttr.includes("absolute") ||
      (parseInt(el.style.zIndex) || 0) > 50;

    if (!isLikelyFixed) return false;   // ← fast exit for 95 % of elements

    // Now it's worth paying for the full style read
    const style = window.getComputedStyle(el);
    const pos = style.position;
    if (pos !== "fixed" && pos !== "absolute") return false;

    const zIndex = parseInt(style.zIndex) || 0;
    if (zIndex <= 50) return false;

    // Only call getBoundingClientRect when we've already committed to checking
    const rect = el.getBoundingClientRect();
    const isBigEnough =
      rect.width  > window.innerWidth  * 0.5 ||
      rect.height > window.innerHeight * 0.5;
    if (!isBigEnough) return false;

    const isInvisibleOrTransparent =
      style.opacity === "0" ||
      style.backgroundColor === "transparent" ||
      style.backgroundColor === "rgba(0, 0, 0, 0)";

    const hasAdLink =
      el.hasAttribute("onclick") ||
      (el.dataset && Object.keys(el.dataset).some(k => /ad|click|track|zone/i.test(k)));

    return isInvisibleOrTransparent || hasAdLink;
  }

  document.addEventListener("click", function (e) {
    // FIX: on safe streaming sites, cap ancestor walk at 8 levels to avoid
    //      traversing YouTube's deep player shadow-DOM on every click.
    const MAX_WALK = onSafeSite ? 8 : 20;
    let el = e.target;
    let depth = 0;

    while (el && el !== document.body && depth < MAX_WALK) {
      if (looksLikeAdOverlay(el)) {
        e.stopPropagation();
        e.preventDefault();
        console.warn("CyberGuard: removed ad overlay element", el);
        el.remove();
        return;
      }
      el = el.parentElement;
      depth++;
    }
  }, true);

  // ── 3. Proactively scan & remove known ad overlay patterns on page load ──
  // FIX: narrow the CSS selector so we only look at fixed/absolute elements
  //      with high z-index — not every div/span/a on the page.
  let sweepScheduled = false;   // throttle flag

  function sweepOverlays() {
    if (sweepScheduled) return;
    sweepScheduled = true;
    setTimeout(() => { sweepScheduled = false; }, 2000); // max once per 2 s

    // FIX: querySelectorAll with a compound selector is far cheaper than
    //      fetching all divs/spans and computing styles in JS.
    // We still have to call getComputedStyle here, but on far fewer nodes.
    const candidates = document.querySelectorAll(
      "div[style*='position:fixed'], div[style*='position: fixed']," +
      "div[style*='position:absolute'], div[style*='position: absolute']"
    );

    candidates.forEach(el => {
      if (!el.isConnected) return;
      if (SAFE_TAGS.has(el.tagName)) return;

      let style, rect;
      try {
        style = window.getComputedStyle(el);
        rect  = el.getBoundingClientRect();
      } catch (e) {
        return; // node detached between isConnected check and style read
      }

      const zIndex = parseInt(style.zIndex) || 0;
      if (zIndex <= 1000) return;

      const isLarge =
        rect.width  > window.innerWidth  * 0.8 &&
        rect.height > window.innerHeight * 0.8;
      if (!isLarge) return;

      const isTransparent =
        style.backgroundColor === "transparent" ||
        style.backgroundColor === "rgba(0, 0, 0, 0)";
      const isNotContent =
        el.children.length === 0 ||
        el.querySelectorAll("video,img").length === 0;

      if (isTransparent && isNotContent) {
        el.remove(); // remove first
        console.warn("CyberGuard: proactively removed overlay"); // log after, no el reference
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", sweepOverlays);
  } else {
    sweepOverlays();
  }

  setTimeout(sweepOverlays, 1500);
  setTimeout(sweepOverlays, 4000);

})();