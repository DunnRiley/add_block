import serial
import uinput
import time

PORT = "/dev/ttyACM0"
BAUD = 9600

# Define all the keys we'll need
KEYS = (
    uinput.KEY_UP,
    uinput.KEY_DOWN,
    uinput.KEY_LEFT,
    uinput.KEY_RIGHT,
    uinput.KEY_ENTER,
    uinput.KEY_TAB,
    uinput.KEY_SPACE,
    uinput.KEY_PLAYPAUSE,
    uinput.KEY_NEXTSONG,
    uinput.KEY_PREVIOUSSONG,
)

def press(device, key):
    """Simulate a full key press and release."""
    device.emit_click(key)
    time.sleep(0.05)

# Button code -> action
BUTTON_MAP = {
    "64": lambda d: press(d, uinput.KEY_PLAYPAUSE),
    "67": lambda d: press(d, uinput.KEY_NEXTSONG),
    "68": lambda d: press(d, uinput.KEY_PREVIOUSSONG),
    "24": lambda d: press(d, uinput.KEY_UP),
    "82": lambda d: press(d, uinput.KEY_DOWN),
    "8":  lambda d: press(d, uinput.KEY_LEFT),
    "90": lambda d: press(d, uinput.KEY_RIGHT),
    "28": lambda d: press(d, uinput.KEY_ENTER),
    "22": lambda d: press(d, uinput.KEY_TAB),
    "74": lambda d: press(d, uinput.KEY_SPACE),
}

print("Remote controller starting...")

with uinput.Device(KEYS, name="ir-remote") as device:
    print("Virtual keyboard created. Listening on", PORT)
    time.sleep(0.5)  # Give the device a moment to register with the OS

    ser = serial.Serial(PORT, BAUD, timeout=1)

    while True:
        line = ser.readline().decode(errors="ignore").strip()

        if not line:
            continue

        print("Received:", line)

        if line == "69":
            import subprocess
            print("Shutdown triggered")
            subprocess.run(["sudo", "shutdown", "now"])
            break

        action = BUTTON_MAP.get(line)
        if action:
            action(device)
        else:
            print(f"  (no mapping for '{line}')")