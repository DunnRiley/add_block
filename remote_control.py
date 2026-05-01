import serial
import os

PORT = "/dev/ttyACM0"
BAUD = 9600

ser = serial.Serial(PORT, BAUD, timeout=1)

print("Remote controller running...")

while True:
    line = ser.readline().decode(errors="ignore").strip()

    if not line:
        continue

    print("Received:", line)

    # Map your remote buttons here
    if line == "64":
        os.system("playerctl play-pause")

    elif line == "67":
        os.system("playerctl next")

    elif line == "68":
        os.system("playerctl previous")

    elif line == "69":
        print("Shutdown triggered")
        os.system("sudo shutdown now")

     # Navigation mapping
    elif line == "24":
        os.system("xdotool key Up")

    elif line == "82":
        os.system("xdotool key Down")

    elif line == "8":
        os.system("xdotool key Left")

    elif line == "90":
        os.system("xdotool key Right")

    elif line == "28":
        os.system("xdotool key Return")

    elif line == "22":
        os.system("xdotool key Tab")

    elif line == "74":
        os.system("xdotool key Space")      