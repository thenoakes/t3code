#!/bin/sh
# Builds Nexus from this checkout, signed with your Developer ID, and installs it over the
# installed app. Run it from the project's scripts menu ("Install Nexus") or a terminal:
#
#   sh fork/install-mac.sh [--notarize] [--skip-build]
#
#   --notarize    Also notarize, with the nexus-notary keychain profile. Only needed to share
#                 the app with other Macs; a build installed here runs without it.
#   --skip-build  Install the newest build in release/ instead of building.
#
# Nexus has to quit to be replaced, and quitting ends the terminal this runs in, so a detached
# helper waits for Nexus to close, swaps the app and reopens it. It logs to
# ~/Library/Logs/Nexus/install.log.
set -eu

APP_ID=com.thenoakes.nexus
APP_PATH=${NEXUS_APP_PATH:-/Applications/Nexus.app}
LOG_DIR="$HOME/Library/Logs/Nexus"
LOG="$LOG_DIR/install.log"
ROOT=$(cd "$(dirname "$0")/.." && pwd)

notarize=false
build=true
for arg in "$@"; do
  case "$arg" in
    --notarize) notarize=true ;;
    --skip-build) build=false ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

case "$(uname -m)" in
  arm64) arch=arm64 ;;
  x86_64) arch=x64 ;;
  *) echo "Unsupported Mac: $(uname -m)" >&2; exit 1 ;;
esac

cd "$ROOT"

if $build; then
  # Terminals may not have mise active; `mise exec` reads the repo's .node-version.
  # Install too: on an older Node, pnpm skips native bindings whose engines it doesn't meet.
  if command -v mise >/dev/null 2>&1; then
    run="mise exec --"
  elif [ -x /opt/homebrew/bin/mise ]; then
    run="/opt/homebrew/bin/mise exec --"
  else
    run=""
  fi
  if $notarize; then
    export APPLE_KEYCHAIN_PROFILE="${APPLE_KEYCHAIN_PROFILE:-nexus-notary}"
  else
    unset APPLE_KEYCHAIN_PROFILE APPLE_API_KEY APPLE_API_KEY_ID APPLE_API_ISSUER APPLE_ID
  fi
  # A pull can move the lockfile; building against stale node_modules fails on missing exports.
  $run vp install --frozen-lockfile
  $run node scripts/build-desktop-artifact.ts --platform mac --target zip --arch "$arch" --signed
fi

zip=$(ls -t release/Nexus-*-"$arch".zip 2>/dev/null | head -n 1 || true)
if [ -z "$zip" ]; then
  echo "No Nexus build in release/. Run without --skip-build." >&2
  exit 1
fi

stage=$(mktemp -d "${TMPDIR:-/tmp}/nexus-install.XXXXXX")
ditto -x -k "$zip" "$stage"
new_app="$stage/Nexus.app"
codesign --verify --deep --strict "$new_app"
version=$(defaults read "$new_app/Contents/Info" CFBundleShortVersionString)

cat >"$stage/swap.sh" <<'SWAP'
set -eu
app_id=$1 new_app=$2 app_path=$3 stage=$4
: >"$stage/detached"
running() { [ "$(osascript -e "application id \"$app_id\" is running" 2>/dev/null)" = true ]; }
echo "$(date '+%F %T') Installing $new_app to $app_path"
# Let the script that started this exit before its terminal goes away.
sleep 1
if running; then osascript -e "tell application id \"$app_id\" to quit" >/dev/null || true; fi
waited=0
while running; do
  sleep 1
  waited=$((waited + 1))
  if [ "$waited" -ge 600 ]; then
    echo "Nexus did not quit within 10 minutes. The new build is still at $new_app."
    exit 1
  fi
done
# Swaps the bundle's Contents, not the bundle: renaming an entry in /Applications needs admin
# rights, but the bundle's owner can change what is inside it.
mkdir -p "$app_path"
previous="$app_path/Contents.previous"
rm -rf "$previous"
if [ -d "$app_path/Contents" ]; then mv "$app_path/Contents" "$previous"; fi
if ! ditto "$new_app/Contents" "$app_path/Contents"; then
  echo "Copying the new build failed; putting the previous app back."
  rm -rf "$app_path/Contents"
  if [ -d "$previous" ]; then mv "$previous" "$app_path/Contents"; fi
  open "$app_path"
  exit 1
fi
rm -rf "$previous" "$stage"
touch "$app_path"
open "$app_path"
echo "$(date '+%F %T') Installed and reopened."
SWAP

mkdir -p "$LOG_DIR"
# setsid puts the helper in its own session, so closing Nexus and this terminal leaves it running.
nohup perl -MPOSIX=setsid -e 'setsid() or die "setsid: $!"; exec @ARGV' \
  /bin/sh "$stage/swap.sh" "$APP_ID" "$new_app" "$APP_PATH" "$stage" >>"$LOG" 2>&1 &

# Nexus's Update button stops this script's process group once it exits, so wait until the helper
# has left the group; exiting first took the helper down with it.
waited=0
while [ ! -e "$stage/detached" ]; do
  sleep 0.1
  waited=$((waited + 1))
  if [ "$waited" -ge 100 ]; then
    echo "The install helper did not start. The new build is at $new_app; see $LOG."
    exit 1
  fi
done

echo "Nexus $version is built. Nexus will quit, update and reopen in a moment."
echo "If it doesn't, see $LOG."
