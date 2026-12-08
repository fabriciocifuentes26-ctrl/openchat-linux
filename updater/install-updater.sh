#!/usr/bin/env bash
# Install the OpenChat auto-updater for the current user (no root needed).
#
#   ./updater/install-updater.sh              # ~/.local/bin + systemd user unit
#   sudo ./updater/install-updater.sh         # /usr/bin + global autostart
#
# It then starts the updater immediately.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ "$(id -u)" = 0 ]; then
  PREFIX=/usr
  install -Dm0755 "$HERE/openchat-updater" "$PREFIX/bin/openchat-updater"
  install -Dm0644 "$HERE/openchat-updater.service" /usr/lib/systemd/user/openchat-updater.service
  install -Dm0644 "$HERE/openchat-updater.desktop" /etc/xdg/autostart/openchat-updater.desktop
  mkdir -p /etc/systemd/user/default.target.wants
  ln -sf /usr/lib/systemd/user/openchat-updater.service \
    /etc/systemd/user/default.target.wants/openchat-updater.service
  echo "Installed system-wide. It starts at every graphical login."
else
  install -Dm0755 "$HERE/openchat-updater" "$HOME/.local/bin/openchat-updater"
  mkdir -p "$HOME/.config/autostart"
  sed -e "s|/usr/bin/openchat-updater|$HOME/.local/bin/openchat-updater|" \
      "$HERE/openchat-updater.desktop" > "$HOME/.config/autostart/openchat-updater.desktop"
  chmod 0644 "$HOME/.config/autostart/openchat-updater.desktop"
  install -Dm0644 "$HERE/openchat-updater.service" "$HOME/.config/systemd/user/openchat-updater.service"
  sed -i -e "s|/usr/bin/openchat-updater|$HOME/.local/bin/openchat-updater|" \
      "$HOME/.config/systemd/user/openchat-updater.service"
  systemctl --user daemon-reload 2>/dev/null || true
  systemctl --user enable --now openchat-updater.service 2>/dev/null || true
  echo "Installed for $USER in ~/.local/bin. It starts at login."
fi

echo "Run it once now with: openchat-updater --once"
