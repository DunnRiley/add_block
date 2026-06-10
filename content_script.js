// content_script.js — Enhanced ad overlay removal
(function () {
  
  // ── 1. Override window.open to suppress ad popups ───────────────────────
  const originalOpen = window.open;
  window.open = function (url, target, features) {
    if (!url || url === "about:blank" || url === "") {
      console.warn("CyberGuard: suppressed blank window.open()");
      return null;
    }
    
    // Check for suspicious URLs
    if (isUrlSuspicious(url)) {
      console.warn("CyberGuard: suppressed suspicious window.open() →", url);
      return null;
    }
    
    // Force all popups to open in same tab to prevent popunders
    return originalOpen.call(window, url, "_self", "");
  };
  
  // Helper to check if URL looks suspicious
  function isUrlSuspicious(url) {
    if (!url) return false;
    const suspicious = [
      /pop(up|under|ad)/i,
      /clickthru/i,
      /redirect/i,
      /(go|click)\.php/i,
      /(?:v2006|u-tk|wvdme|073m)\.com/i,
    ];
    return suspicious.some(p => p.test(url));
  }
  
  // ── 2. Instant popup detection (before rendering) ───────────────────────
  function instantPopupDetection() {
    function checkForNewElements() {
      const suspiciousDivs = document.querySelectorAll(
        "div[style*='position: fixed'], div[style*='position:absolute'], " +
        "div[style*='display: block'], div[class*='popup'], div[class*='modal'], " +
        "div[id*='popup'], div[id*='modal'], div[class*='overlay']"
      );
      
      for (const el of suspiciousDivs) {
        let style;
        try {
          style = window.getComputedStyle(el);
        } catch(e) { continue; }
        
        const pos = style.position;
        if ((pos === 'fixed' || pos === 'absolute') && 
            (parseInt(style.zIndex) || 0) > 100) {
          el.remove();
          console.warn("CyberGuard: instantly removed popup element");
        }
      }
      requestAnimationFrame(checkForNewElements);
    }
    
    requestAnimationFrame(checkForNewElements);
  }
  
  instantPopupDetection();
  
  // ── 3. Safe site detection (skip YouTube, Netflix, etc) ─────────────────
  const SAFE_HOSTS = ["youtube.com", "youtu.be", "netflix.com", "twitch.tv", "vimeo.com"];
  const onSafeSite = SAFE_HOSTS.some(h => location.hostname.includes(h));
  const SAFE_TAGS = new Set(["VIDEO","IFRAME","BUTTON","INPUT","A","SELECT",
                              "TEXTAREA","NAV","HEADER","FOOTER","MAIN","BODY","HTML"]);
  
  // ── 4. Enhanced ad overlay detection ────────────────────────────────────
  function looksLikeAdOverlay(el) {
    if (!el || el === document.body || el === document.documentElement) return false;
    if (SAFE_TAGS.has(el.tagName)) return false;
    
    // Quick attribute check
    const styleAttr = el.getAttribute("style") || "";
    const classAttr = el.getAttribute("class") || "";
    const idAttr = el.getAttribute("id") || "";
    
    // Check for popup-related classes/IDs
    const popupKeywords = /popup|modal|overlay|lightbox|advert|banner|interstitial/i;
    if (popupKeywords.test(classAttr) || popupKeywords.test(idAttr)) {
      return true;
    }
    
    const isLikelyFixed = styleAttr.includes("fixed") || 
                          styleAttr.includes("absolute") ||
                          (parseInt(el.style.zIndex) || 0) > 50;
    
    if (!isLikelyFixed) return false;
    
    // Full style check
    let style, rect;
    try {
      style = window.getComputedStyle(el);
      rect = el.getBoundingClientRect();
    } catch(e) { return false; }
    
    const pos = style.position;
    if (pos !== "fixed" && pos !== "absolute") return false;
    
    const zIndex = parseInt(style.zIndex) || 0;
    if (zIndex <= 50) return false;
    
    // Check if it covers significant portion of screen
    const isLarge = rect.width > window.innerWidth * 0.3 || 
                    rect.height > window.innerHeight * 0.3;
    
    const isInvisible = style.opacity === "0" ||
                        style.visibility === "hidden" ||
                        style.backgroundColor === "transparent" ||
                        style.backgroundColor === "rgba(0, 0, 0, 0)";
    
    const hasAdAttributes = el.hasAttribute("onclick") ||
                            el.getAttribute("data-ad") !== null ||
                            el.getAttribute("data-google-query-id") !== null;
    
    return (isLarge && isInvisible) || hasAdAttributes;
  }
  
  // ── 5. Click handler with faster removal ────────────────────────────────
  document.addEventListener("click", function (e) {
    const MAX_WALK = onSafeSite ? 8 : 15;
    let el = e.target;
    let depth = 0;
    
    while (el && el !== document.body && depth < MAX_WALK) {
      if (looksLikeAdOverlay(el)) {
        e.stopPropagation();
        e.preventDefault();
        console.warn("CyberGuard: removed ad overlay on click", el);
        el.remove();
        return;
      }
      el = el.parentElement;
      depth++;
    }
  }, true);
  
  // ── 6. MutationObserver for dynamically added popups ────────────────────
  function watchForNewPopups() {
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        for (const node of mutation.addedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          
          // Check if this new element is a popup
          const popupSelectors = [
            "div[class*='popup']", "div[class*='modal']", "div[class*='overlay']",
            "div[class*='lightbox']", "div[id*='popup']", "div[id*='modal']",
            "div[class*='interstitial']", "div[style*='position: fixed']"
          ];
          
          let isPopup = false;
          for (const selector of popupSelectors) {
            if (node.matches && node.matches(selector)) {
              isPopup = true;
              break;
            }
          }
          
          if (isPopup) {
            // Check style before removing
            try {
              const style = window.getComputedStyle(node);
              const zIndex = parseInt(style.zIndex) || 0;
              if (zIndex > 100 || style.position === 'fixed') {
                node.remove();
                console.warn("CyberGuard: removed dynamically added popup");
              }
            } catch(e) {}
          }
          
          // Also check for iframes that might be ads
          if (node.tagName === 'IFRAME') {
            try {
              const src = node.src || "";
              if (isUrlSuspicious(src)) {
                node.remove();
                console.warn("CyberGuard: removed suspicious iframe");
              }
            } catch(e) {}
          }
        }
      }
    });
    
    if (document.body) {
      observer.observe(document.body, { childList: true, subtree: true });
    } else {
      document.addEventListener("DOMContentLoaded", () => {
        observer.observe(document.body, { childList: true, subtree: true });
      });
    }
  }
  
  // ── 7. Proactive overlay sweep ──────────────────────────────────────────
  let sweepScheduled = false;
  
  function sweepOverlays() {
    if (sweepScheduled) return;
    sweepScheduled = true;
    setTimeout(() => { sweepScheduled = false; }, 1000);
    
    // Target suspicious elements
    const candidates = document.querySelectorAll(
      "div[style*='position:fixed'], div[style*='position: fixed'], " +
      "div[style*='position:absolute'], div[style*='position: absolute'], " +
      "div[class*='popup'], div[class*='modal'], div[id*='popup'], " +
      "div[class*='overlay'], div[class*='interstitial']"
    );
    
    candidates.forEach(el => {
      if (!el.isConnected) return;
      if (SAFE_TAGS.has(el.tagName)) return;
      
      let style, rect;
      try {
        style = window.getComputedStyle(el);
        rect = el.getBoundingClientRect();
      } catch (e) {
        return;
      }
      
      const zIndex = parseInt(style.zIndex) || 0;
      if (zIndex <= 100) return;
      
      const isLarge = rect.width > window.innerWidth * 0.5 &&
                      rect.height > window.innerHeight * 0.5;
      
      const isTransparent = style.backgroundColor === "transparent" ||
                            style.backgroundColor === "rgba(0, 0, 0, 0)";
      
      const hasNoContent = el.children.length === 0 ||
                           el.querySelectorAll("video,img,iframe").length === 0;
      
      if (isLarge && isTransparent && hasNoContent) {
        el.remove();
        console.warn("CyberGuard: proactively removed overlay");
      }
    });
  }
  
  // ── 8. Initialize all detectors ─────────────────────────────────────────
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      sweepOverlays();
      watchForNewPopups();
    });
  } else {
    sweepOverlays();
    watchForNewPopups();
  }
  
  // Multiple delayed sweeps for late-loading popups
  setTimeout(sweepOverlays, 500);
  setTimeout(sweepOverlays, 1500);
  setTimeout(sweepOverlays, 3000);
  
})();