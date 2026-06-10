#!/bin/bash
# CyberGuard - Update Blocklist Script
# Run weekly via cron: 0 2 * * 0 /path/to/update_blocklist.sh

echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  CyberGuard Blocklist Updater"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

# Create backup
BACKUP_FILE="/etc/hosts.backup.$(date +%Y%m%d)"
if [ ! -f "$BACKUP_FILE" ]; then
    sudo cp /etc/hosts "$BACKUP_FILE"
    echo "✓ Created backup: $BACKUP_FILE"
fi

# Fetch blocklists
TEMP_HOSTS="/tmp/cyberguard_hosts"
cat /etc/hosts | grep -v "^#" | head -20 > "$TEMP_HOSTS"

echo "" >> "$TEMP_HOSTS"
echo "# CyberGuard Blocklist - $(date)" >> "$TEMP_HOSTS"

# StevenBlack's unified hosts
echo "Fetching StevenBlack hosts..."
curl -s "https://raw.githubusercontent.com/StevenBlack/hosts/master/alternates/fakenews-gambling-porn/hosts" | \
    grep -E "^0\.0\.0\.0" | head -5000 >> "$TEMP_HOSTS"

# Additional ad domains
echo "Adding streaming-site domains..."
cat >> "$TEMP_HOSTS" << 'EOF'

# Streaming site ad networks
0.0.0.0 v2006.com
0.0.0.0 u-tk.com
0.0.0.0 wvdme.com
0.0.0.0 073m.com
0.0.0.0 zerodrifts.com
0.0.0.0 rostelshute.shop
0.0.0.0 popads.net
0.0.0.0 popcash.net
0.0.0.0 propellerads.com
0.0.0.0 adsterra.com
0.0.0.0 monetag.com
0.0.0.0 exoclick.com
0.0.0.0 juicyads.com
0.0.0.0 hilltopads.net
0.0.0.0 yllix.com
0.0.0.0 trafficjunky.net
0.0.0.0 trafficholder.com
0.0.0.0 revcontent.com
0.0.0.0 taboola.com
0.0.0.0 outbrain.com

# URL shorteners (redirect chains)
0.0.0.0 bit.ly
0.0.0.0 tinyurl.com
0.0.0.0 adf.ly
0.0.0.0 shorte.st
0.0.0.0 ouo.io
0.0.0.0 linkvertise.com
0.0.0.0 exe.io
0.0.0.0 bc.vc
0.0.0.0 sh.st
0.0.0.0 fumacrom.com
0.0.0.0 shrink.me
0.0.0.0 gplinks.in
0.0.0.0 clk.sh
EOF

# Apply new hosts file
sudo cp "$TEMP_HOSTS" /etc/hosts

# Clear DNS cache
if command -v systemctl &> /dev/null && systemctl is-active systemd-resolved &> /dev/null; then
    sudo systemd-resolve --flush-caches
    echo "✓ Flushed systemd-resolved cache"
elif command -v dscacheutil &> /dev/null; then
    sudo dscacheutil -flushcache
    echo "✓ Flushed DNS cache"
fi

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "  Update complete!"
echo "  Total blocked domains: $(grep -c "^0\.0\.0\.0" /etc/hosts)"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"