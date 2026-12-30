#!/usr/bin/env bash
# Merge thin into a branch made from nexus, and regenerate the files both sides generate.
# Usage: fork/merge-thin.sh   (run again after resolving any conflicts it lists)
set -euo pipefail

root="$(git rev-parse --show-toplevel)"
cd "$root"

catalog=apps/web/src/i18n/translations/en.json
budget=apps/server/src/provider/agentContextBudget.json
annotation_css=apps/desktop/src/preview/AnnotationStyles.generated.ts

# Non-interactive shells often skip mise activation and get an older Node.
run() {
  if command -v mise > /dev/null; then mise exec -- "$@"; else "$@"; fi
}

if ! git merge-base --is-ancestor nexus HEAD; then
  echo "Run this on nexus or a branch made from it." >&2
  exit 1
fi

if git rev-parse -q --verify MERGE_HEAD > /dev/null; then
  if [ "$(git rev-parse MERGE_HEAD)" != "$(git rev-parse thin)" ]; then
    echo "Another merge is in progress; finish or abort it first." >&2
    exit 1
  fi
  echo "Continuing the merge of thin."
else
  if ! git diff --quiet || ! git diff --cached --quiet; then
    echo "Working tree has changes; commit or stash them first." >&2
    exit 1
  fi
  if git merge-base --is-ancestor thin HEAD; then
    echo "thin is already merged."
    exit 0
  fi
  git config rerere.enabled true
  git config rerere.autoupdate true
  git merge --no-ff --no-commit thin || true
  # A merge that never started leaves nothing to continue.
  git rev-parse -q --verify MERGE_HEAD > /dev/null
fi

# Generated files start from thin's side, even where git or rerere merged them, and are rebuilt below.
git checkout MERGE_HEAD -- "$catalog" "$budget" "$annotation_css"
if git ls-files --unmerged -- pnpm-lock.yaml | grep -q .; then
  git checkout --theirs -- pnpm-lock.yaml
fi

# The generators read the sources, so they cannot run over conflict markers.
unmerged="$(git diff --name-only --diff-filter=U -- . ':!pnpm-lock.yaml')"
if [ -n "$unmerged" ]; then
  echo
  echo "Resolve these and git add them, then run fork/merge-thin.sh again:"
  echo "$unmerged"
  exit 1
fi

run vp i
git add pnpm-lock.yaml
run node apps/desktop/scripts/build-preview-annotation-css.mjs
(cd apps/web && run vp run i18n:generate)
run vp fmt "$catalog"
run node fork/measure-context-budget.mjs
git add "$catalog" "$budget" "$annotation_css"

echo
echo "Ready to commit. Type-check and commit:"
echo "  mise exec -- vp run check apps/server apps/web apps/desktop packages/client-runtime packages/shared packages/contracts && mise exec -- git commit"
