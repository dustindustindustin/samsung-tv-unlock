#!/usr/bin/env bash
# Build, install and launch Clean Home in one step.
#
# Two traps this script exists to absorb:
#   1. tizen package -o is resolved from the CLI's own directory unless absolute.
#   2. tizen install fails silently when the .wgt path contains a space, and the
#      package is named after <name> in config.xml ("Clean Home.wgt").
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [ -z "${PROFILE:-}" ]; then
  echo "PROFILE is required. Use tools/setup.sh, or set it to a profile from:" >&2
  echo "  tizen security-profiles list" >&2
  exit 1
fi
PACKAGE_ID="tvunlock02"
APP_ID="tvunlock02.Launcher"
OUT="$ROOT/build/launcher"
SAFE="$ROOT/build/CleanHome.wgt"
FAMILY_DIR="${CLEANHOME_FAMILY_DIR:-}"

STAGE="$(mktemp -d "${TMPDIR:-/tmp}/cleanhome-launcher.XXXXXX")"
trap 'rm -rf "$STAGE"' EXIT
PYTHON="${PYTHON:-python3}"
if ! command -v "$PYTHON" >/dev/null 2>&1; then PYTHON=python; fi
cp -R "$ROOT/apps/Launcher" "$STAGE/Launcher"
# Never ship local config, backups, or credentials, even if they are untracked.
rm -f "$STAGE/Launcher/config.js" "$STAGE/Launcher/config.example.js" \
      "$STAGE/Launcher/.DS_Store" "$STAGE/Launcher/.tproject" \
      "$STAGE/Launcher"/*.bak "$STAGE/Launcher"/*.pem "$STAGE/Launcher"/*.p12
rm -f "$STAGE/Launcher/wallpapers/README.md"
find "$STAGE/Launcher" -name '.DS_Store' -delete 2>/dev/null || true
"$PYTHON" "$ROOT/tools/build-wallpaper-catalog.py" --launcher "$STAGE/Launcher"
if [ -n "$FAMILY_DIR" ]; then
  "$PYTHON" "$ROOT/tools/prepare-family-wallpapers.py" --source "$FAMILY_DIR" --launcher "$STAGE/Launcher"
fi

export PATH="$HOME/tizen-studio/tools:$HOME/tizen-studio/tools/ide/bin:$PATH"

rm -rf "$OUT"
tizen package -t wgt -s "$PROFILE" -o "$OUT" -- "$STAGE/Launcher"

SRC="$(find "$OUT" -name '*.wgt' | head -1)"
[ -n "$SRC" ] || { echo "no .wgt produced" >&2; exit 1; }

cp "$SRC" "$SAFE"
echo "package: $SAFE ($(du -h "$SAFE" | cut -f1))"

CHECK_ARGS=("$ROOT/tools/check-package.py" "$SAFE")
if [ -d "$STAGE/Launcher/wallpapers/family" ]; then CHECK_ARGS+=(--allow-family); fi
"$PYTHON" "${CHECK_ARGS[@]}"

tizen install -n "$SAFE"
# tizen run -p takes the package id, not the application id. On this Tizen 6.1
# CLI the run command can NPE after a clean install, so fall back to the TV's
# fixed was_execute command (application id) before failing the deploy.
if ! tizen run -p "$PACKAGE_ID"; then
  echo "tizen run failed; trying sdb shell 0 was_execute $APP_ID" >&2
  LAUNCH_OUT="$(sdb shell 0 was_execute "$APP_ID" 2>&1 || true)"
  if [ -n "$LAUNCH_OUT" ]; then printf '%s\n' "$LAUNCH_OUT"; fi
  case "$LAUNCH_OUT" in
    *launched*|*"launch app"*) ;;
    *)
      echo "app launch failed; install succeeded — open Clean Home from the TV's Apps list." >&2
      exit 1
      ;;
  esac
fi
