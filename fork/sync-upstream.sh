#!/usr/bin/env bash
# Merge upstream/main into the thin branch and re-apply this fork's removals.
# Usage: fork/sync-upstream.sh   (run on a clean `thin` checkout)
set -euo pipefail

root="$(git rev-parse --show-toplevel)"
cd "$root"

if [ "$(git branch --show-current)" != "thin" ]; then
  echo "Run this on the thin branch." >&2
  exit 1
fi
if ! git diff --quiet || ! git diff --cached --quiet; then
  echo "Working tree has changes; commit or stash them first." >&2
  exit 1
fi

# Remember conflict resolutions in the files the fork edits, so each is resolved once.
git config rerere.enabled true
git config rerere.autoupdate true

git fetch upstream
git branch -f main upstream/main

if git merge --no-ff --no-commit upstream/main; then
  echo "Merged without conflicts."
else
  echo "Merge reported conflicts; re-applying removals before listing what is left."
fi

specs=()
while IFS= read -r spec; do
  case "$spec" in "" | \#*) continue ;; esac
  specs+=("$spec")
done < fork/removed-paths.txt
# One call, so :! exclusions apply to the other pathspecs. -f because files upstream adds under
# a removed path arrive staged, which plain `git rm` refuses to delete.
git rm -rqf --ignore-unmatch -- "${specs[@]}"

# The lockfile is regenerated rather than merged.
if git ls-files --unmerged -- pnpm-lock.yaml | grep -q .; then
  git checkout --theirs -- pnpm-lock.yaml
fi

# Keep the local Node version in step with upstream's engines pin.
engines_node="$(node -p "require('./package.json').engines.node")"
if [ "$(cat .node-version 2>/dev/null)" != "$engines_node" ]; then
  echo "$engines_node" > .node-version
  git add .node-version
  echo "Node pin moved to $engines_node; install it (mise install) before continuing."
fi

vp i
git add pnpm-lock.yaml

unmerged="$(git diff --name-only --diff-filter=U)"
if [ -n "$unmerged" ]; then
  echo
  echo "Resolve these, then run: git add <files> && git commit"
  echo "$unmerged"
  exit 1
fi

echo
echo "Ready to commit. Before committing, check for new references to removed code:"
echo "  git diff --cached --name-only | xargs grep -l -E 'apps/(mobile|marketing)' 2>/dev/null"
echo "Then run: vp run typecheck (in apps/server, apps/web, packages/client-runtime) and git commit"
