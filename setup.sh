#!/bin/bash
# CyberGuard Controller Bridge - Ubuntu Setup
# Run this once: bash setup.sh

set -e

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  CyberGuard Controller Bridge Setup"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""

# Python deps
echo "[ 1/3 ] Installing Python dependencies..."
pip3 install inputs websockets --break-system-packages 2>/dev/null \
  || pip3 install inputs websockets

# Controller permissions (Xbox controller shows up as /dev/input/jsX or eventX)
echo "[ 2/3 ] Adding user to 'input' group for controller access..."
sudo usermod -aG input "$USER"

# Optional: udev rule so you don't need sudo
echo "[ 3/3 ] Adding udev rule for Xbox controller..."
RULE='SUBSYSTEM=="input", ATTRS{idVendor}=="045e", MODE="0666"'
RULE_FILE="/etc/udev/rules.d/99-xbox-controller.rules"
if [ ! -f "$RULE_FILE" ]; then
  echo "$RULE" | sudo tee "$RULE_FILE" > /dev/null
  sudo udevadm control --reload-rules
  echo "       udev rule added."
else
  echo "       udev rule already exists, skipping."
fi

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  Setup complete!"
echo ""
echo "  IMPORTANT: Log out and back in (or reboot)"
echo "  for the 'input' group change to take effect."
echo ""
echo "  To start the bridge:"
echo "    python3 controller_bridge.py"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo ""