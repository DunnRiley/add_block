// remote_popup.js

let activeTabId = null;
let pollTimer = null;

// ── Inject the content script into the active tab, then start polling ────────
async function init() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id) return;
  activeTabId = tab.id;

  try {
    await chrome.scripting.executeScript({
      target: { tabId: activeTabId },
      files: ["remote.js"]
    });
  } catch (e) {
    // Already injected or restricted page — that's fine
  }

  pollStatus();
  pollTimer = setInterval(pollStatus, 1500);
}

// ── Send a command to the page and get a response ────────────────────────────
function send(action, extra = {}) {
  if (!activeTabId) return;
  chrome.tabs.sendMessage(activeTabId, { action, ...extra }, (resp) => {
    if (chrome.runtime.lastError) return; // tab not ready yet
    if (resp && resp.ok) applyStatus(resp);
  });
}

// ── Poll video status to keep UI in sync ─────────────────────────────────────
function pollStatus() {
  if (!activeTabId) return;
  chrome.tabs.sendMessage(activeTabId, { action: "status" }, (resp) => {
    if (chrome.runtime.lastError) return;
    if (resp && resp.ok) applyStatus(resp);
    else showNoVideo(true);
  });
}

// ── Update the UI from a status response ─────────────────────────────────────
function applyStatus(s) {
  showNoVideo(false);

  // Play/pause button
  const playIcon  = document.getElementById("playIcon");
  const playLabel = document.getElementById("playLabel");
  if (s.paused !== undefined) {
    playIcon.textContent  = s.paused ? "▶" : "⏸";
    playLabel.textContent = s.paused ? "PLAY" : "PAUSE";
  }

  // Mute button
  if (s.muted !== undefined) {
    document.getElementById("muteIcon").textContent = s.muted ? "🔇" : "🔊";
  }

  // Status bar
  const statusEl = document.getElementById("status");
  const label    = document.getElementById("statusLabel");
  if (s.paused !== undefined) {
    statusEl.className = s.paused ? "paused" : "playing";
    const cur = fmt(s.currentTime);
    const dur = fmt(s.duration);
    label.textContent = s.paused
      ? `Paused  ${cur} / ${dur}`
      : `Playing  ${cur} / ${dur}  ${s.rate !== 1 ? s.rate + "×" : ""}`;
  }

  // Progress bar
  if (s.currentTime !== undefined && s.duration) {
    const pct = (s.currentTime / s.duration) * 100;
    document.getElementById("progressFill").style.width = pct + "%";
  }

  // Volume slider
  if (s.volume !== undefined) {
    document.getElementById("volSlider").value = s.volume;
    document.getElementById("volPct").textContent = s.volume + "%";
  }

  // Speed buttons
  if (s.rate !== undefined) {
    document.querySelectorAll(".speed-btn").forEach(btn => {
      btn.classList.toggle("active", parseFloat(btn.dataset.rate) === s.rate);
    });
  }
}

function showNoVideo(yes) {
  document.getElementById("noVideo").style.display    = yes ? "block" : "none";
  document.getElementById("controls").style.display   = yes ? "none"  : "block";
  document.getElementById("status").style.display     = yes ? "none"  : "flex";
  document.querySelector(".progress-wrap").style.display = yes ? "none" : "block";
}

function fmt(sec) {
  if (!sec || isNaN(sec)) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60).toString().padStart(2, "0");
  return `${m}:${s}`;
}

// ── Button wiring ─────────────────────────────────────────────────────────────
document.getElementById("btnPlay").addEventListener("click", () => send("play_pause"));
document.getElementById("btnFullscreen").addEventListener("click", () => send("fullscreen"));
document.getElementById("btnMute").addEventListener("click", () => send("mute"));
document.getElementById("btnBack10").addEventListener("click", () => send("seek", { seconds: -10 }));
document.getElementById("btnFwd10").addEventListener("click",  () => send("seek", { seconds: 10 }));
document.getElementById("btnFwd30").addEventListener("click",  () => send("seek", { seconds: 30 }));

document.querySelectorAll(".speed-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    send("speed", { rate: parseFloat(btn.dataset.rate) });
  });
});

document.getElementById("volSlider").addEventListener("input", (e) => {
  const vol = parseInt(e.target.value);
  document.getElementById("volPct").textContent = vol + "%";
  send("volume", { delta: (vol / 100) - (vol / 100) }); // visual only while dragging
});
document.getElementById("volSlider").addEventListener("change", (e) => {
  // On release: compute delta from current video volume, send absolute via workaround
  chrome.tabs.sendMessage(activeTabId, { action: "status" }, (resp) => {
    if (!resp || !resp.ok) return;
    const target = parseInt(e.target.value) / 100;
    const delta = target - resp.volume / 100;
    send("volume", { delta });
  });
});

// ── Keyboard shortcuts (while popup is focused) ───────────────────────────────
document.addEventListener("keydown", (e) => {
  switch (e.code) {
    case "Space":     e.preventDefault(); send("play_pause");           break;
    case "KeyF":      send("fullscreen");                                break;
    case "KeyM":      send("mute");                                      break;
    case "ArrowLeft": send("seek", { seconds: -10 });                    break;
    case "ArrowRight":send("seek", { seconds: 10 });                     break;
    case "ArrowUp":   send("volume", { delta: 0.1 });                    break;
    case "ArrowDown": send("volume", { delta: -0.1 });                   break;
  }
});

// Clean up polling when popup closes
window.addEventListener("unload", () => clearInterval(pollTimer));

init();