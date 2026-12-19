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

# A sync pushed from another machine must be built on, not merged beside a second one.
git fetch origin
for branch in thin nexus; do
  git rev-parse -q --verify "refs/heads/$branch" > /dev/null || continue
  git rev-parse -q --verify "refs/remotes/origin/$branch" > /dev/null || continue
  if ! git merge-base --is-ancestor "origin/$branch" "$branch"; then
    echo "$branch is missing commits from origin/$branch. Merge origin/$branch into $branch first." >&2
    exit 1
  fi
  if [ "$(git rev-parse "$branch")" != "$(git rev-parse "origin/$branch")" ]; then
    echo "Warning: $branch has commits not pushed to origin."
  fi
done

# Remember conflict resolutions in the files the fork edits, so each is resolved once.
git config rerere.enabled true
git config rerere.autoupdate true

# Non-interactive shells often skip mise activation and get an older Node, under which installs
# silently drop native bindings. Run Node tooling through mise when it is available.
run() {
  if command -v mise > /dev/null; then mise exec -- "$@"; else "$@"; fi
}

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
engines_node="$(run node -p "require('./package.json').engines.node")"
if [ "$(cat .node-version 2>/dev/null)" != "$engines_node" ]; then
  echo "$engines_node" > .node-version
  git add .node-version
  echo "Node pin moved to $engines_node; install it (mise install) before continuing."
fi

# Install only once nothing but the lockfile conflicts: a conflicted pnpm-workspace.yaml stops it.
unmerged="$(git diff --name-only --diff-filter=U -- . ':!pnpm-lock.yaml')"
if [ -n "$unmerged" ]; then
  echo
  echo "Resolve these and git add them, then run:"
  echo "  mise exec -- vp i && git add pnpm-lock.yaml"
  echo "  mise exec -- node apps/desktop/scripts/build-preview-annotation-css.mjs && git add apps/desktop/src/preview/AnnotationStyles.generated.ts"
  echo "$unmerged"
  exit 1
fi

run vp i
git add pnpm-lock.yaml

# Upstream commits this generated file without always regenerating it, so the first desktop build
# after a sync would leave the tree dirty.
run node apps/desktop/scripts/build-preview-annotation-css.mjs
git add apps/desktop/src/preview/AnnotationStyles.generated.ts

echo
echo "Ready to commit. Before committing, check for new references to removed code:"
echo "  git diff --cached --name-only | xargs grep -l -E 'apps/(mobile|marketing)' 2>/dev/null"
echo "Then type-check and commit:"
echo "  mise exec -- vp run check apps/server apps/web apps/desktop packages/client-runtime packages/shared packages/contracts && git commit"
echo "Then push thin, merge it into nexus and push nexus, so a sync on another machine starts from it:"
echo "  git push origin thin"
