// remote.js — injected into the page, listens for commands from the remote popup
(function () {
  if (window.__cyberguardRemoteLoaded) return;
  window.__cyberguardRemoteLoaded = true;

  function getVideo() {
    // Find the most likely "main" video: largest playing one, or just the first
    const videos = Array.from(document.querySelectorAll("video"));
    if (!videos.length) return null;
    const playing = videos.filter(v => !v.paused && !v.ended);
    if (playing.length) return playing.reduce((a, b) => a.duration > b.duration ? a : b);
    return videos.reduce((a, b) => (a.videoWidth * a.videoHeight) > (b.videoWidth * b.videoHeight) ? a : b);
  }

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    const video = getVideo();

    switch (msg.action) {

      case "play_pause":
        if (!video) return sendResponse({ ok: false, reason: "no video" });
        if (video.paused) video.play();
        else video.pause();
        sendResponse({ ok: true, paused: video.paused });
        break;

      case "fullscreen":
        if (!video) return sendResponse({ ok: false, reason: "no video" });
        if (!document.fullscreenElement) {
          // Try the video's parent container first (preserves player controls)
          const container = video.closest("[class*='player'], [class*='Player'], [class*='wrap'], [id*='player'], [id*='Player']") || video;
          container.requestFullscreen().catch(() => video.requestFullscreen());
        } else {
          document.exitFullscreen();
        }
        sendResponse({ ok: true });
        break;

      case "seek":
        if (!video) return sendResponse({ ok: false, reason: "no video" });
        video.currentTime = Math.max(0, Math.min(video.duration, video.currentTime + msg.seconds));
        sendResponse({ ok: true, currentTime: video.currentTime });
        break;

      case "volume":
        if (!video) return sendResponse({ ok: false, reason: "no video" });
        video.volume = Math.max(0, Math.min(1, video.volume + msg.delta));
        video.muted = false;
        sendResponse({ ok: true, volume: video.volume });
        break;

      case "mute":
        if (!video) return sendResponse({ ok: false, reason: "no video" });
        video.muted = !video.muted;
        sendResponse({ ok: true, muted: video.muted });
        break;

      case "speed":
        if (!video) return sendResponse({ ok: false, reason: "no video" });
        video.playbackRate = msg.rate;
        sendResponse({ ok: true, rate: video.playbackRate });
        break;

      case "status":
        if (!video) return sendResponse({ ok: false, reason: "no video" });
        sendResponse({
          ok: true,
          paused: video.paused,
          muted: video.muted,
          volume: Math.round(video.volume * 100),
          currentTime: video.currentTime,
          duration: video.duration,
          rate: video.playbackRate,
          fullscreen: !!document.fullscreenElement
        });
        break;

      default:
        sendResponse({ ok: false, reason: "unknown action" });
    }
    return true; // keep channel open for async responses
  });
})();