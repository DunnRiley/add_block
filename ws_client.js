// ws_client.js — injected into every page, connects to the local controller bridge
(function () {
  if (window.__cyberguardWsLoaded) return;
  window.__cyberguardWsLoaded = true;

  const WS_URL = "ws://localhost:9876";
  const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2];
  let ws = null;
  let reconnectTimer = null;

  // ── Find the main video on the page ────────────────────────────────────────
  function getVideo() {
    const videos = Array.from(document.querySelectorAll("video"));
    if (!videos.length) return null;
    const playing = videos.filter(v => !v.paused && !v.ended && v.readyState >= 2);
    const pool = playing.length ? playing : videos;
    return pool.reduce((a, b) =>
      (a.videoWidth * a.videoHeight) >= (b.videoWidth * b.videoHeight) ? a : b
    );
  }

  // ── Execute a command object from the bridge ────────────────────────────────
  function execute(msg) {
    const video = getVideo();

    switch (msg.action) {
      case "ping": return; // keepalive, no-op

      case "play_pause":
        if (!video) return;
        video.paused ? video.play() : video.pause();
        break;

      case "fullscreen":
        if (!video) return;
        if (!document.fullscreenElement) {
          const container =
            video.closest("[class*='player'],[class*='Player'],[id*='player'],[id*='Player'],[class*='wrap']")
            || video;
          container.requestFullscreen().catch(() => video.requestFullscreen());
        } else {
          document.exitFullscreen();
        }
        break;

      case "seek":
        if (!video) return;
        video.currentTime = Math.max(0, Math.min(video.duration || 0, video.currentTime + msg.seconds));
        break;

      case "volume":
        if (!video) return;
        video.volume = Math.max(0, Math.min(1, video.volume + msg.delta));
        video.muted = false;
        break;

      case "mute":
        if (!video) return;
        video.muted = !video.muted;
        break;

      case "speed_step": {
        if (!video) return;
        const cur = video.playbackRate;
        const idx = SPEEDS.findIndex(s => Math.abs(s - cur) < 0.01);
        const next = idx === -1
          ? 1
          : SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, idx + msg.direction))];
        video.playbackRate = next;
        showOSD(`${next}×`);
        break;
      }

      case "reload_page":
        window.location.reload();
        break;

      default:
        break;
    }
  }

  // ── Tiny on-screen display so you know commands are landing ────────────────
  let osdTimer = null;
  function showOSD(text) {
    let osd = document.getElementById("__cg_osd");
    if (!osd) {
      osd = document.createElement("div");
      osd.id = "__cg_osd";
      Object.assign(osd.style, {
        position: "fixed",
        bottom: "60px",
        left: "50%",
        transform: "translateX(-50%)",
        background: "rgba(0,0,0,0.75)",
        color: "#e8ff47",
        fontFamily: "monospace",
        fontSize: "1.4em",
        padding: "6px 18px",
        borderRadius: "8px",
        zIndex: "2147483647",
        pointerEvents: "none",
        transition: "opacity 0.3s"
      });
      document.body.appendChild(osd);
    }
    osd.textContent = text;
    osd.style.opacity = "1";
    clearTimeout(osdTimer);
    osdTimer = setTimeout(() => { osd.style.opacity = "0"; }, 1200);
  }

  // ── WebSocket connection with auto-reconnect ────────────────────────────────
  function connect() {
    if (ws && (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN)) return;

    try {
      ws = new WebSocket(WS_URL);
    } catch (e) {
      scheduleReconnect();
      return;
    }

    ws.onopen = () => {
      console.log("CyberGuard: controller bridge connected");
      clearTimeout(reconnectTimer);
    };

    ws.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data);
        execute(msg);
      } catch (err) {
        console.warn("CyberGuard ws_client: bad message", e.data);
      }
    };

    ws.onerror = () => {};  // handled by onclose

    ws.onclose = () => {
      scheduleReconnect();
    };
  }

  function scheduleReconnect() {
    clearTimeout(reconnectTimer);
    reconnectTimer = setTimeout(connect, 3000);
  }

  // Start connecting once the page is interactive
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", connect);
  } else {
    connect();
  }
})();