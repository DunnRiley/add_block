// content_script.js — injected into every page at document_start
(function () {

  // ── 1. Override window.open to suppress ad popups ───────────────────────
  const originalOpen = window.open;
  window.open = function (url, target, features) {
    if (!url || url === "about:blank" || url === "") {
      console.warn("CyberGuard: suppressed blank window.open()");
      return null;
    }
    // Force into same tab — background.js will close it if suspicious
    return originalOpen.call(window, url, "_self", "");
  };

  // ── 2. Detect & dismiss ad overlays on click ─────────────────────────────
  // Streaming sites inject invisible full-screen divs that hijack clicks.
  // Strategy: on ANY click, walk up the DOM from the clicked element and
  // check if any ancestor looks like an ad overlay. If found, remove it
  // from the DOM entirely (more reliable than reloading).

  function looksLikeAdOverlay(el) {
    if (!el || el === document.body || el === document.documentElement) return false;

    const tag = el.tagName;
    // Never touch actual media or interactive elements
    if (["VIDEO", "IFRAME", "BUTTON", "INPUT", "A", "SELECT"].includes(tag)) return false;

    const style = window.getComputedStyle(el);
    const rect = el.getBoundingClientRect();

    const isPositioned = style.position === "fixed" || style.position === "absolute";
    const isBigEnough = rect.width > window.innerWidth * 0.5 || rect.height > window.innerHeight * 0.5;
    const isInvisibleOrTransparent =
      style.opacity === "0" ||
      style.backgroundColor === "transparent" ||
      style.backgroundColor === "rgba(0, 0, 0, 0)" ||
      style.pointerEvents === "all";
    const hasHighZIndex = (parseInt(style.zIndex) || 0) > 50;
    const hasAdLink =
      el.hasAttribute("onclick") ||
      (el.dataset && Object.keys(el.dataset).some(k => /ad|click|track|zone/i.test(k)));

    return isPositioned && isBigEnough && (isInvisibleOrTransparent || hasHighZIndex || hasAdLink);
  }

  document.addEventListener("click", function (e) {
    // Walk up the DOM tree from the clicked element
    let el = e.target;
    while (el && el !== document.body) {
      if (looksLikeAdOverlay(el)) {
        e.stopPropagation();
        e.preventDefault();
        console.warn("CyberGuard: removed ad overlay element", el);
        // Remove it from the DOM so it can't fire again
        el.remove();
        return;
      }
      el = el.parentElement;
    }
  }, true); // capture phase

  // ── 3. Proactively scan & remove known ad overlay patterns on page load ──
  // Runs after DOM is ready and removes suspicious overlays before you click.
  function sweepOverlays() {
    const candidates = document.querySelectorAll("div, span, a");
    candidates.forEach(el => {
      if (!document.contains(el)) return;
      const style = window.getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const zIndex = parseInt(style.zIndex) || 0;

      const isFixed = style.position === "fixed";
      const isLarge = rect.width > window.innerWidth * 0.8 && rect.height > window.innerHeight * 0.8;
      const isHighZ = zIndex > 1000;
      const isTransparent =
        style.backgroundColor === "transparent" ||
        style.backgroundColor === "rgba(0, 0, 0, 0)";
      const isNotContent = el.children.length === 0 || el.querySelectorAll("video,img").length === 0;

      if (isFixed && isLarge && isHighZ && isTransparent && isNotContent) {
        console.warn("CyberGuard: proactively removed overlay", el);
        el.remove();
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", sweepOverlays);
  } else {
    sweepOverlays();
  }

  // Run again after a short delay since ads often inject after page load
  setTimeout(sweepOverlays, 1500);
  setTimeout(sweepOverlays, 4000);

})();