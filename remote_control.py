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
    if line == "69":
        os.system("playerctl play-pause")

    elif line == "70":
        os.system("playerctl next")

    elif line == "71":
        os.system("playerctl previous")

    elif line == "90":
        print("Shutdown triggered")
        os.system("sudo shutdown now")

     # Navigation mapping
    elif line == "2":
        os.system("xdotool key Up")

    elif line == "8":
        os.system("xdotool key Down")

    elif line == "4":
        os.system("xdotool key Left")

    elif line == "6":
        os.system("xdotool key Right")

    elif line == "5":
        os.system("xdotool key Return")

    elif line == "0":
        os.system("xdotool key Tab")

    elif line == "POWER":
        os.system("sudo shutdown now")      