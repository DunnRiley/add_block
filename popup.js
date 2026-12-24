chrome.storage.local.get(["logs", "stats"], (data) => {
  const logs = data.logs || [];
  const stats = data.stats || { redirect: 0, popup: 0, adRequest: 0 };
  const list = document.getElementById("logList");

  // Update counters from persistent stats (includes DNR-blocked ad requests)
  document.getElementById("countRedirect").textContent = stats.redirect || 0;
  document.getElementById("countPopup").textContent = stats.popup || 0;
  document.getElementById("countAds").textContent = stats.adRequest || 0;
  document.getElementById("countTotal").textContent =
    (stats.redirect || 0) + (stats.popup || 0) + (stats.adRequest || 0);

  if (logs.length === 0) {
    list.innerHTML = '<div class="empty">No blocked activity yet.<br>Browse the web to see results.</div>';
    return;
  }

  logs.slice().reverse().forEach(log => {
    const item = document.createElement("li");
    item.className = log.type;

    const label = {
      "redirect": "↪ Redirect",
      "popup-blocked": "✕ Popup Tab",
      "popup-window-blocked": "✕ Popup Window",
      "adRequest": "◼ Ad Request"
    }[log.type] || log.type;

    item.innerHTML = `
      <div class="row-top">
        <span class="tag">${label}</span>
        <span class="time">${log.time}</span>
      </div>
      <div class="url" ></div>
    `;
    item.querySelector(".url").textContent = log.url;
    item.querySelector(".url").title = log.url;
    list.appendChild(item);
  });
});

document.getElementById("clearBtn").addEventListener("click", () => {
  chrome.storage.local.set({ logs: [], stats: { redirect: 0, popup: 0, adRequest: 0 } }, () => {
    window.close();
  });
});

document.getElementById("remoteBtn").addEventListener("click", () => {
  chrome.windows.create({
    url: chrome.runtime.getURL("remote_popup.html"),
    type: "popup",
    width: 300,
    height: 520
  });
  window.close();
});

// Allow or un-allow the current site
chrome.tabs.query({ active: true, currentWindow: true }, ([tab]) => {
  const btn = document.getElementById("allowBtn");
  if (!tab?.url?.startsWith("http")) { btn.style.display = "none"; return; }
  const host = new URL(tab.url).hostname;
  chrome.storage.local.get("allowlist", ({ allowlist = [] }) => {
    const on = allowlist.includes(host);
    btn.textContent = (on ? "Remove " : "Allow ") + host;
    btn.onclick = () => {
      const next = on ? allowlist.filter(h => h !== host) : [...allowlist, host];
      chrome.storage.local.set({ allowlist: next }, () => window.close());
    };
  });
});
