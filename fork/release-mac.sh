#!/bin/sh
# Builds a Nexus download for other people's Macs: signed, notarized by Apple and packed as a DMG.
#
#   sh fork/release-mac.sh [--draft]
#
#   --draft   Also upload it to a draft GitHub release. Nobody else sees a draft until you
#             publish it on GitHub, which is also when its tag is created. The commit must be
#             pushed and the checkout clean; without --draft neither is needed.
#
# Needs a Developer ID certificate and the nexus-notary keychain profile (see FORK.md). Builds for
# Apple silicon only. Never installs anything; output goes to release/public/<tag>.
set -eu

ROOT=$(cd "$(dirname "$0")/.." && pwd)
cd "$ROOT"
REPO=thenoakes/t3code
PROFILE=${APPLE_KEYCHAIN_PROFILE:-nexus-notary}

draft=false
case "${1:-}" in
  "") ;;
  --draft) draft=true ;;
  *) echo "Unknown option: $1" >&2; exit 2 ;;
esac
fail() { echo "$1" >&2; exit 1; }

[ "$(uname -m)" = arm64 ] || fail "Releases are built on an Apple silicon Mac."
commit=$(git rev-parse HEAD)
if $draft; then
  [ -z "$(git status --porcelain)" ] || fail "Commit or stash your changes first."
  git fetch --quiet origin nexus
  git merge-base --is-ancestor "$commit" origin/nexus || fail "Push this commit to origin/nexus first."
fi
identity=$(security find-identity -v -p codesigning |
  sed -n 's/.*"\(Developer ID Application: [^"]*\)".*/\1/p' | head -n 1)
[ -n "$identity" ] || fail "No Developer ID Application certificate in the keychain."
xcrun notarytool history --keychain-profile "$PROFILE" >/dev/null 2>&1 ||
  fail "The $PROFILE notary login doesn't work. See FORK.md to store it."

version=$(node -e 'import("./scripts/lib/fork-version.ts").then((m) => console.log(m.resolveForkBuild(".").version))')
tag="nexus-$version"
n=2
while gh release view "$tag" -R "$REPO" >/dev/null 2>&1; do
  tag="nexus-$version-$n"
  n=$((n + 1))
done
out="$ROOT/release/public/$tag"
rm -rf "$out"
mkdir -p "$out"

if command -v mise >/dev/null 2>&1; then run="mise exec --"; else run=""; fi
$run vp install --frozen-lockfile
# NEXUS_RELEASE leaves out this checkout's path, and the Rust flag the home folder's.
unset NEXUS_CODESIGN_TIMESTAMP
NEXUS_RELEASE=1 APPLE_KEYCHAIN_PROFILE="$PROFILE" \
  RUSTFLAGS="--remap-path-prefix=$HOME=/build" \
  $run node scripts/build-desktop-artifact.ts --platform mac --target dmg --arch arm64 --signed \
  --output-dir "$out/build"

dmg="$out/Nexus-$version-arm64.dmg"
mv "$out/build/Nexus-$version-arm64.dmg" "$dmg"
rm -rf "$out/build"

# The app inside is already notarized; the DMG is too, so it opens cleanly while offline.
echo "Notarizing the DMG..."
codesign --force --timestamp --sign "$identity" "$dmg"
xcrun notarytool submit "$dmg" --keychain-profile "$PROFILE" --wait
xcrun stapler staple "$dmg"

echo "Checking the download..."
mount=$(mktemp -d "${TMPDIR:-/tmp}/nexus-release.XXXXXX")
hdiutil attach "$dmg" -nobrowse -readonly -quiet -mountpoint "$mount"
trap 'hdiutil detach "$mount" -quiet || true; rmdir "$mount" 2>/dev/null || true' EXIT
codesign --verify --deep --strict "$mount/Nexus.app"
xcrun stapler validate -q "$mount/Nexus.app"
spctl --assess --type execute "$mount/Nexus.app"
spctl --assess --type open --context context:primary-signature "$dmg"
if leaked=$(grep -rlF "$HOME/" "$mount/Nexus.app"); then
  fail "The app contains your home folder's path: $leaked"
fi
# Values from .env that look secret must not be in a public build.
if [ -f .env ]; then
  grep -E '^[A-Z0-9_]*(KEY|TOKEN|SECRET|PASSWORD)[A-Z0-9_]*=' .env | grep -v PUBLISHABLE |
    sed -e 's/^[^=]*=//' -e "s/^[\"']//" -e "s/[\"']\$//" | awk 'length >= 8' >"$mount.secrets"
  if [ -s "$mount.secrets" ] && grep -rqFf "$mount.secrets" "$mount/Nexus.app"; then
    rm -f "$mount.secrets"
    fail "The app contains a secret from .env."
  fi
  rm -f "$mount.secrets"
fi
(cd "$out" && shasum -a 256 "$(basename "$dmg")" >SHA256SUMS)
echo "Ready: $dmg"

if $draft; then
  upstream=$(node -p 'require("./apps/server/package.json").version')
  cat >"$out/notes.md" <<NOTES
Nexus $version for Macs with Apple silicon. Based on T3 Code $upstream.

Download the DMG, open it and drag Nexus into Applications. You also need Claude Code or Codex
installed and signed in. To update, download a newer release and replace the app.

Nexus is an unofficial fork of T3 Code. It is not affiliated with, endorsed by or maintained by
T3 Tools, Inc.
NOTES
  gh release create "$tag" "$dmg" "$out/SHA256SUMS" -R "$REPO" --draft --target "$commit" \
    --title "Nexus $version" --notes-file "$out/notes.md"
fi
