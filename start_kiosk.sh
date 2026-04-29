#!/bin/bash

# Give system time to boot
sleep 10

# Start controller script
python3 /home/pi/controller_bridge.py &

# Small delay to avoid conflicts
sleep 2

# Launch Chromium in kiosk mode with your local page
snap run chromium \
--kiosk \
--noerrdialogs \
--disable-infobars \
file:///home/pi/kiosk-site/index.html