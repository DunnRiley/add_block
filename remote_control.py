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
