#!/bin/bash
# Started by the launch agent that `nexus-deploy --install` writes. Runs the current release.
set -euo pipefail

ROOT="${NEXUS_LIVE_ROOT:-$HOME/nexus-live}"
PORT="${NEXUS_PORT:-3773}"
DATA_HOME="${NEXUS_HOME:-$HOME/.nexus}"
MISE="${MISE:-/opt/homebrew/bin/mise}"
# Resolve the symlink once, so a deploy cannot change files under a running server.
RELEASE="$(cd -P "$ROOT/current" && pwd)"
# Agents inherit this PATH. launchd does not read shell startup files.
export PATH="$HOME/.local/bin:$HOME/.local/share/mise/shims:/opt/homebrew/bin:/opt/homebrew/sbin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin"
export LANG="${LANG:-en_US.UTF-8}"
NODE="$(cd "$RELEASE" && "$MISE" which node)"
export PATH="$(dirname "$NODE"):$PATH"

cd "$HOME"
exec "$NODE" "$RELEASE/apps/server/dist/bin.mjs" serve --lan --no-browser --port "$PORT" --base-dir "$DATA_HOME"
