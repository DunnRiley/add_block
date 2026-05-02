import serial
import subprocess
import time

PORT = "/dev/ttyACM0"
BAUD = 9600

ser = serial.Serial(PORT, BAUD, timeout=1)

print("Remote controller running...")

def send_key(key):
    """Send a keystroke to the currently focused window."""
    subprocess.run(
        ["xdotool", "key", "--clearmodifiers", "--window", "getactivewindow", key],
        check=False
    )

def send_key_focused(key):
    """Fallback: get focused window ID first, then send key."""
    try:
        win_id = subprocess.check_output(["xdotool", "getactivewindow"]).strip()
        subprocess.run(["xdotool", "key", "--window", win_id.decode(), key], check=False)
    except subprocess.CalledProcessError:
        # Last resort fallback
        subprocess.run(["xdotool", "key", key], check=False)

while True:
    line = ser.readline().decode(errors="ignore").strip()

    if not line:
        continue

    print("Received:", line)

    # Media controls
    if line == "64":
        subprocess.run(["playerctl", "play-pause"], check=False)

    elif line == "67":
        subprocess.run(["playerctl", "next"], check=False)

    elif line == "68":
        subprocess.run(["playerctl", "previous"], check=False)

    elif line == "69":
        print("Shutdown triggered")
        subprocess.run(["sudo", "shutdown", "now"], check=False)

    # Navigation
    elif line == "24":
        send_key("Up")

    elif line == "82":
        send_key("Down")

    elif line == "8":
        send_key("Left")

    elif line == "90":
        send_key("Right")

    elif line == "28":
        send_key("Return")

    elif line == "22":
        send_key("Tab")

    elif line == "74":
        send_key("space")

    time.sleep(0.05)  # Small debounce to avoid key repeat flooding