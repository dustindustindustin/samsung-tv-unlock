#!/usr/bin/env bash
# Guided standalone setup: connect, build, install. No Spotify, no system changes.
#
#   tools/setup.sh
#   tools/setup.sh --tv 192.168.1.20 --profile my-cert
#   tools/setup.sh --tv 192.168.1.20 --profile my-cert --family "/path/to/photos"
#
# This only installs a normal developer app. It does not change the Home button,
# boot configuration, or any system database. Uninstall with:
#   tizen uninstall -p tvunlock02
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TV_IP=""; PROFILE=""; FAMILY_DIR=""

while [ $# -gt 0 ]; do
  case "$1" in
    --tv) TV_IP="${2:-}"; shift 2 ;;
    --profile) PROFILE="${2:-}"; shift 2 ;;
    --family) FAMILY_DIR="${2:-}"; shift 2 ;;
    -h|--help) sed -n '2,11p' "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 1 ;;
  esac
done

export PATH="$HOME/tizen-studio/tools:$HOME/tizen-studio/tools/ide/bin:$PATH"
command -v tizen >/dev/null || { echo "tizen CLI not found in PATH" >&2; exit 1; }
command -v sdb >/dev/null || { echo "sdb not found in PATH" >&2; exit 1; }

if [ -z "$TV_IP" ]; then
  read -r -p "TV IP address: " TV_IP
fi
[ -n "$TV_IP" ] || { echo "a TV IP is required" >&2; exit 1; }
if ! [[ "$TV_IP" =~ ^((25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])$ ]]; then
  echo "invalid IPv4 address: $TV_IP" >&2
  exit 1
fi

echo "connecting to $TV_IP:26101"
sdb connect "$TV_IP:26101" >/dev/null 2>&1 || true
if ! sdb devices | grep -q "$TV_IP"; then
  echo "TV not connected. Check the IP, and that the TV allows developer mode." >&2
  sdb devices >&2
  exit 1
fi

if [ -z "$PROFILE" ]; then
  echo
  echo "certificate profiles:"
  tizen security-profiles list 2>/dev/null | sed 's/^/  /'
  read -r -p "profile name: " PROFILE
fi
[ -n "$PROFILE" ] || { echo "a profile is required" >&2; exit 1; }

if [ -n "$FAMILY_DIR" ]; then
  [ -d "$FAMILY_DIR" ] || { echo "family photo directory not found: $FAMILY_DIR" >&2; exit 1; }
  export CLEANHOME_FAMILY_DIR="$FAMILY_DIR"
fi

echo "building with profile $PROFILE"
PROFILE="$PROFILE" "$ROOT/tools/deploy-launcher.sh"

echo
echo "installed. Open Clean Home from the TV's Apps list."
echo "uninstall with: tizen uninstall -p tvunlock02"
