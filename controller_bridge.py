#!/usr/bin/env python3
"""
CyberGuard Xbox Controller Bridge
----------------------------------
Reads an Xbox controller via /dev/input and sends commands
to Chrome via a local WebSocket that the extension connects to.

Install dependencies:
    pip3 install inputs websockets

Run:
    python3 controller_bridge.py
"""

import asyncio
import json
import logging
import sys
import threading
import time
from collections import defaultdict

# ── Try to import deps, give friendly errors ──────────────────────────────────
try:
    from inputs import get_gamepad, UnpluggedError
except ImportError:
    print("Missing 'inputs' library.  Run:  pip3 install inputs")
    sys.exit(1)

try:
    import websockets
    from websockets.server import serve
except ImportError:
    print("Missing 'websockets' library.  Run:  pip3 install websockets")
    sys.exit(1)

# ── Config ────────────────────────────────────────────────────────────────────
WS_HOST = "localhost"
WS_PORT = 9876          # must match extension ws_client.js
DEADZONE = 8000         # stick deadzone (out of 32767)
HOLD_REPEAT_DELAY = 0.4 # seconds before a held button repeats
HOLD_REPEAT_RATE  = 0.15

logging.basicConfig(level=logging.INFO, format="%(asctime)s  %(message)s")
log = logging.getLogger("bridge")

# ── Shared state ──────────────────────────────────────────────────────────────
connected_clients: set = set()
command_queue: asyncio.Queue = None   # set after event loop starts

# Xbox button → action mapping
# https://github.com/zeth/inputs#xbox-360-controller
BUTTON_MAP = {
    "BTN_SOUTH":  "play_pause",    # A
    "BTN_NORTH":  "fullscreen",    # Y
    "BTN_WEST":   "mute",          # X
    "BTN_EAST":   "reload_page",   # B  — reload to dismiss overlays
    "BTN_TL":     "seek_back",     # LB  −10s
    "BTN_TR":     "seek_fwd",      # RB  +10s
    "BTN_SELECT": "speed_down",    # Back/View
    "BTN_START":  "speed_up",      # Start/Menu
    "BTN_THUMBL": "vol_down",      # L3
    "BTN_THUMBR": "vol_up",        # R3
}

# D-pad (ABS_HAT0X / ABS_HAT0Y)
DPAD_MAP = {
    ("ABS_HAT0X", -1): "seek_back",   # D-pad left
    ("ABS_HAT0X",  1): "seek_fwd",    # D-pad right
    ("ABS_HAT0Y", -1): "vol_up",      # D-pad up
    ("ABS_HAT0Y",  1): "vol_down",    # D-pad down
}

# Commands that translate to extension messages
COMMAND_ACTIONS = {
    "play_pause":  {"action": "play_pause"},
    "fullscreen":  {"action": "fullscreen"},
    "mute":        {"action": "mute"},
    "reload_page": {"action": "reload_page"},
    "seek_back":   {"action": "seek", "seconds": -10},
    "seek_fwd":    {"action": "seek", "seconds": 10},
    "vol_up":      {"action": "volume", "delta": 0.1},
    "vol_down":    {"action": "volume", "delta": -0.1},
    "speed_up":    {"action": "speed_step", "direction": 1},
    "speed_down":  {"action": "speed_step", "direction": -1},
}

# ── WebSocket server ──────────────────────────────────────────────────────────
async def ws_handler(websocket):
    log.info(f"Extension connected: {websocket.remote_address}")
    connected_clients.add(websocket)
    try:
        # Send a ping immediately so extension knows bridge is alive
        await websocket.send(json.dumps({"action": "ping"}))
        async for _ in websocket:
            pass  # we don't receive from extension currently
    except websockets.exceptions.ConnectionClosed:
        pass
    finally:
        connected_clients.discard(websocket)
        log.info("Extension disconnected")

async def broadcast(msg: dict):
    if not connected_clients:
        return
    data = json.dumps(msg)
    dead = set()
    for ws in connected_clients:
        try:
            await ws.send(data)
        except websockets.exceptions.ConnectionClosed:
            dead.add(ws)
    connected_clients.difference_update(dead)

async def command_dispatcher():
    """Reads from queue and broadcasts to all connected extensions."""
    while True:
        cmd = await command_queue.get()
        await broadcast(cmd)
        log.info(f"→ {cmd}")

# ── Controller reader (runs in a thread) ─────────────────────────────────────
def enqueue(cmd_name: str):
    """Thread-safe: puts a command on the asyncio queue."""
    if command_queue is None:
        return
    action = COMMAND_ACTIONS.get(cmd_name)
    if action:
        asyncio.run_coroutine_threadsafe(command_queue.put(action), loop)

def controller_thread():
    """Blocking loop that reads gamepad events."""
    hold_timers: dict = {}   # button → (last_fire_time, is_held)
    dpad_state: dict = {}    # axis → current value

    log.info("Waiting for Xbox controller…  (plug it in if not connected)")

    while True:
        try:
            events = get_gamepad()
        except UnpluggedError:
            log.warning("Controller unplugged, retrying in 2s…")
            time.sleep(2)
            continue
        except Exception as e:
            log.error(f"Controller error: {e}")
            time.sleep(1)
            continue

        for event in events:
            etype = event.ev_type
            code  = event.code
            value = event.state

            # ── Digital buttons ──────────────────────────────────────────────
            if etype == "Key" and code in BUTTON_MAP:
                cmd = BUTTON_MAP[code]
                if value == 1:   # pressed
                    enqueue(cmd)
                    hold_timers[code] = time.time()
                elif value == 0: # released
                    hold_timers.pop(code, None)

            # ── D-pad ────────────────────────────────────────────────────────
            if etype == "Absolute" and code in ("ABS_HAT0X", "ABS_HAT0Y"):
                prev = dpad_state.get(code, 0)
                dpad_state[code] = value
                if value != 0 and value != prev:
                    key = (code, value)
                    if key in DPAD_MAP:
                        enqueue(DPAD_MAP[key])

            # ── Left stick Y → volume (when held) ────────────────────────────
            if etype == "Absolute" and code == "ABS_Y":
                if abs(value) > DEADZONE:
                    delta = -0.005 * (value / 32767)  # slow continuous vol
                    asyncio.run_coroutine_threadsafe(
                        command_queue.put({"action": "volume", "delta": delta}),
                        loop
                    )

            # ── Right stick X → seek (when held) ─────────────────────────────
            if etype == "Absolute" and code == "ABS_RX":
                if abs(value) > DEADZONE:
                    seconds = 0.3 * (value / 32767)  # slow scrub
                    asyncio.run_coroutine_threadsafe(
                        command_queue.put({"action": "seek", "seconds": seconds}),
                        loop
                    )

        # ── Hold-to-repeat for D-pad-style buttons ───────────────────────────
        now = time.time()
        for code, last_fire in list(hold_timers.items()):
            if now - last_fire > HOLD_REPEAT_DELAY:
                cmd = BUTTON_MAP.get(code)
                if cmd in ("seek_back", "seek_fwd", "vol_up", "vol_down"):
                    enqueue(cmd)
                    hold_timers[code] = now - (HOLD_REPEAT_DELAY - HOLD_REPEAT_RATE)

# ── Main ──────────────────────────────────────────────────────────────────────
async def main():
    global command_queue
    command_queue = asyncio.Queue()

    # Start controller reader in background thread
    t = threading.Thread(target=controller_thread, daemon=True)
    t.start()

    # Start command dispatcher
    asyncio.create_task(command_dispatcher())

    # Start WebSocket server
    log.info(f"WebSocket server listening on ws://{WS_HOST}:{WS_PORT}")
    log.info("Open Chrome, navigate to a video page, and the extension will connect.")
    log.info("")
    log.info("  Xbox Controller Layout:")
    log.info("  A           → Play / Pause")
    log.info("  Y           → Fullscreen")
    log.info("  X           → Mute")
    log.info("  B           → Reload (dismiss ad overlays)")
    log.info("  LB / RB     → Seek −10s / +10s")
    log.info("  D-pad ←/→   → Seek −10s / +10s")
    log.info("  D-pad ↑/↓   → Volume up / down")
    log.info("  L-stick Y   → Volume (continuous)")
    log.info("  R-stick X   → Scrub (continuous)")
    log.info("  Back/View   → Speed down")
    log.info("  Start/Menu  → Speed up")
    log.info("  L3 / R3     → Volume −/+")
    log.info("")

    async with serve(ws_handler, WS_HOST, WS_PORT):
        await asyncio.Future()  # run forever

if __name__ == "__main__":
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    try:
        loop.run_until_complete(main())
    except KeyboardInterrupt:
        log.info("Stopped.")