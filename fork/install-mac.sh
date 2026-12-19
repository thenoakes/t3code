#!/bin/sh
# Builds Nexus from this checkout and installs it over the installed app. It signs with your
# Developer ID when the keychain has one, and otherwise builds unsigned and signs the result with
# an Apple Development identity if there is one. Run it from the project's
# scripts menu ("Install Nexus") or a terminal:
#
#   sh fork/install-mac.sh [--notarize | --unsigned] [--skip-build] [--no-swap]
#   sh fork/install-mac.sh --swap-staged <dir>
#
#   --notarize           Also notarize, with the nexus-notary keychain profile. Only needed to
#                        share the app with other Macs; a build installed here runs without it.
#   --unsigned           Don't sign, even with a Developer ID. The in-app browser's passkeys
#                        need a signed build.
#   --skip-build         Install the newest build in release/ instead of building.
#   --no-swap            Stop once the build is unpacked and verified, printing
#                        NEXUS_STAGED=<dir>. Nexus's Update button uses this so you choose when
#                        it restarts.
#   --swap-staged <dir>  Quit Nexus and install a build that --no-swap left in <dir>.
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
unsigned=false
build=true
swap=true
staged=""
while [ $# -gt 0 ]; do
  case "$1" in
    --notarize) notarize=true ;;
    --unsigned) unsigned=true ;;
    --skip-build) build=false ;;
    --no-swap) swap=false ;;
    --swap-staged)
      [ $# -ge 2 ] || { echo "--swap-staged needs a directory" >&2; exit 2; }
      staged=$2
      shift
      ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
  shift
done

# Starts the detached helper that quits Nexus, swaps the app in $stage and reopens it.
launch_swap() {
  mkdir -p "$LOG_DIR"
  rm -f "$stage/detached"
  # setsid puts the helper in its own session, so closing Nexus and this terminal leaves it running.
  nohup perl -MPOSIX=setsid -e 'setsid() or die "setsid: $!"; exec @ARGV' \
    /bin/sh "$stage/swap.sh" "$APP_ID" "$stage/Nexus.app" "$APP_PATH" "$stage" >>"$LOG" 2>&1 &

  # Nexus's Update button stops this script's process group once it exits, so wait until the
  # helper has left the group; exiting first took the helper down with it.
  waited=0
  while [ ! -e "$stage/detached" ]; do
    sleep 0.1
    waited=$((waited + 1))
    if [ "$waited" -ge 100 ]; then
      echo "The install helper did not start. The new build is at $stage/Nexus.app; see $LOG."
      exit 1
    fi
  done
}

if [ -n "$staged" ]; then
  stage=$staged
  if [ ! -d "$stage/Nexus.app" ] || [ ! -f "$stage/swap.sh" ]; then
    echo "No staged build in $stage." >&2
    exit 1
  fi
  launch_swap
  echo "Nexus will quit, update and reopen in a moment. If it doesn't, see $LOG."
  exit 0
fi

case "$(uname -m)" in
  arm64) arch=arm64 app_dir=release/mac-arm64 ;;
  x86_64) arch=x64 app_dir=release/mac ;;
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
  if ! $unsigned &&
    ! security find-identity -v -p codesigning 2>/dev/null | grep -q '"Developer ID Application:'; then
    echo "No Developer ID Application identity in the keychain; building unsigned."
    unsigned=true
  fi
  if $unsigned && $notarize; then
    echo "Notarizing needs a Developer ID signature." >&2
    exit 2
  fi
  if $unsigned; then sign_flag=""; else sign_flag="--signed"; fi
  # A build installed only here skips the zip and Apple's per-file signing timestamps, which
  # notarization needs; together they took about three minutes.
  if $notarize; then
    export APPLE_KEYCHAIN_PROFILE="${APPLE_KEYCHAIN_PROFILE:-nexus-notary}"
    target=zip
  else
    unset APPLE_KEYCHAIN_PROFILE APPLE_API_KEY APPLE_API_KEY_ID APPLE_API_ISSUER APPLE_ID
    export NEXUS_CODESIGN_TIMESTAMP=none
    target=dir
  fi
  # A pull can move the lockfile; building against stale node_modules fails on missing exports.
  $run vp install --frozen-lockfile
  $run node scripts/build-desktop-artifact.ts --platform mac --target "$target" --arch "$arch" $sign_flag
fi

zip=$(ls -t release/Nexus-*-"$arch".zip 2>/dev/null | head -n 1 || true)
if ! $notarize && [ -d "$app_dir/Nexus.app" ]; then
  zip=""
elif [ -z "$zip" ]; then
  echo "No Nexus build in release/. Run without --skip-build." >&2
  exit 1
fi

echo "Verifying the build..."
stage=$(mktemp -d "${TMPDIR:-/tmp}/nexus-install.XXXXXX")
# Copied, so a build started while this one waits to install can't change it.
if [ -n "$zip" ]; then
  ditto -x -k "$zip" "$stage"
else
  ditto "$app_dir/Nexus.app" "$stage/Nexus.app"
fi
new_app="$stage/Nexus.app"
# An ad hoc signature changes with every build, so macOS asks for the login password before each
# new build reads its Safe Storage keychain item. A team certificate keeps that trust across builds.
if ! codesign -dv "$new_app" 2>&1 | grep -q '^TeamIdentifier=[A-Z0-9]'; then
  dev_identity=$(security find-identity -v -p codesigning 2>/dev/null |
    sed -n 's/.*"\(Apple Development: [^"]*\)".*/\1/p' | head -n 1)
  if [ -n "$dev_identity" ]; then
    echo "Signing with $dev_identity..."
    codesign --force --deep --sign "$dev_identity" "$new_app"
  fi
fi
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

if ! $swap; then
  echo "Nexus $version is built and ready to install."
  echo "NEXUS_STAGED=$stage"
  exit 0
fi

launch_swap
echo "Nexus $version is built. Nexus will quit, update and reopen in a moment."
echo "If it doesn't, see $LOG."
