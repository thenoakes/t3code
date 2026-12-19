# Nexus fork

This repository is a personal fork of [T3 Code](https://github.com/pingdotgg/t3code). It thins
upstream to what this fork uses, then builds Nexus on top, while still taking upstream changes.

## Branches

- `main` mirrors `upstream/main`. Nothing is committed to it.
- `thin` is `main` plus removals only. Upstream is merged into it with `fork/sync-upstream.sh`.
- `nexus` is `thin` plus this fork's own branding and features. `thin` is merged into it.

Upstream is merged, never rebased, so each conflict is resolved once and `git rerere` replays it.

## Rules for `thin`

- Only remove. No refactors, renames or reformatting of upstream code: every edited line is a
  future merge conflict.
- Delete whole self-contained directories freely and list them in `fork/removed-paths.txt`.
- Where removal would mean editing code that upstream changes often, switch the feature off at its
  registration point instead and leave the code dormant.
- Leave `packages/contracts` schemas and database migrations alone, so stored data keeps decoding.
- Mark every edit to an upstream file with a `Fork:` comment so it can be found with
  `git grep "Fork:"`.

## What is removed

| What                                                                  | How                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Mobile app, its scripts and skill                                     | Deleted (`fork/removed-paths.txt`)                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Marketing site                                                        | Deleted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| GitHub Actions workflows, composite actions and workflow-only scripts | Deleted. `.github/scripts/ci-changes.cjs` stays because `vp run check:changed` imports it.                                                                                                                                                                                                                                                                                                                                                                                                 |
| Providers other than Claude and Codex                                 | Unregistered: `FORK_ENABLED_DRIVERS` in `apps/server/src/provider/builtInDrivers.ts`, and `isManagedDriverAllowed` in `packages/contracts/src/managedPolicy.ts` hides them, and the ACP Registry, everywhere a provider is offered. Their usage readers stay registered; they only read local history.                                                                                                                                                                                     |
| Translations into languages other than English                        | Switched off: `"locales": []` in `apps/web/gt.config.json` and `apps/desktop/gt.config.json`, so `i18n:generate` and `i18n:check` only touch `en.json` and the web app offers English only. The other catalogs stay in place, no longer updated. To turn translations back on, restore upstream's `locales` lists, run `vp run i18n:generate` in each app, then translate what `vp run i18n:untranslated` lists. `apps/web/src/i18n/locales.test.ts` skips itself while the list is empty. |

Kept on purpose: non-GitHub source control hosts stay registered. They only activate for a
repository whose remote is on that host, and removing them breaks dozens of upstream tests.

## Edits that keep tooling working without the removed code

- `pnpm-workspace.yaml`: `allowUnusedPatches: true`, so patches for removed packages can stay
  listed exactly as upstream has them, the `allowBuilds` entry for mobile's markdown tarball
  is dropped, and so is the `apps/mobile-nitro/Modules/*` package pattern, which
  `vp run check:changed` would otherwise fail to read.
- `scripts/knip-check.ts`: unused exports are checked in `apps/*` only. Shared packages keep
  exports whose only consumers were removed.
- `scripts/i18n-check.ts`, `scripts/i18n-untranslated.ts`, `vite.config.ts`: `apps/mobile`
  dropped from their lists.
- `scripts/check-changed.ts`: also compares against `origin/nexus` and `origin/thin`, taking
  whichever merge base is closest, since a diff against `main` lists every removed file and runs
  the whole suite.
- `scripts/build-desktop-artifact.test.ts`: the case that read a deleted workflow is removed.

Root `package.json` scripts such as `mobile:*` and `dev:marketing` are left in place, unused, to
avoid conflicts in that file. The remaining release scripts, such as
`scripts/release-smoke.ts`, are untouched and are not expected to work in this fork.

`AGENTS.md` keeps upstream's text, which still describes the removed surfaces. A `Fork:` note at
its top tells agents what is gone, so the rest of the file needs no edits.

## Syncing upstream

Sync in a separate worktree so the main checkout is left alone. A branch can be checked out in
only one worktree, so keep the main checkout off `thin`:

```bash
git worktree add ../sync-thin thin
cd ../sync-thin
fork/sync-upstream.sh
```

The script merges `upstream/main`, deletes the removed paths again, regenerates the lockfile and
the desktop preview's annotation stylesheet, and lists any conflicts left. Resolve them, type-check, commit. Then merge `thin` into a temporary
branch made from `nexus` in the same worktree, type-check it, and fast-forward `nexus` to it from
wherever `nexus` is checked out (`git merge --ff-only <branch>`). Push both `thin` and `nexus`
straight away: the script refuses to start while either local branch is missing commits from
origin, so a sync on another machine builds on the pushed one instead of beside it.

## Node

The repository needs the Node version in `package.json` `engines` (also written to
`.node-version`, which mise reads). Under an older Node, `vp i` silently skips native bindings
such as oxfmt's and the pre-commit hook fails.
