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

| What                                                                  | How                                                                                                                                                                                                                                                                                                    |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Mobile app, its scripts and skill                                     | Deleted (`fork/removed-paths.txt`)                                                                                                                                                                                                                                                                     |
| Marketing site                                                        | Deleted                                                                                                                                                                                                                                                                                                |
| GitHub Actions workflows, composite actions and workflow-only scripts | Deleted. `.github/scripts/ci-changes.cjs` stays because `vp run check:changed` imports it.                                                                                                                                                                                                             |
| Providers other than Claude and Codex                                 | Unregistered: `FORK_ENABLED_DRIVERS` in `apps/server/src/provider/builtInDrivers.ts`, and `isManagedDriverAllowed` in `packages/contracts/src/managedPolicy.ts` hides them, and the ACP Registry, everywhere a provider is offered. Their usage readers stay registered; they only read local history. |

Kept on purpose: non-GitHub source control hosts stay registered. They only activate for a
repository whose remote is on that host, and removing them breaks dozens of upstream tests.

## Edits that keep tooling working without the removed code

- `pnpm-workspace.yaml`: `allowUnusedPatches: true`, so patches for removed packages can stay
  listed exactly as upstream has them, and the `allowBuilds` entry for mobile's markdown tarball
  is dropped.
- `scripts/knip-check.ts`: unused exports are checked in `apps/*` only. Shared packages keep
  exports whose only consumers were removed.
- `scripts/i18n-check.ts`, `scripts/i18n-untranslated.ts`, `vite.config.ts`: `apps/mobile`
  dropped from their lists.
- `scripts/build-desktop-artifact.test.ts`: the case that read a deleted workflow is removed.

Root `package.json` scripts such as `mobile:*` and `dev:marketing` are left in place, unused, to
avoid conflicts in that file. The remaining release scripts, such as
`scripts/release-smoke.ts`, are untouched and are not expected to work in this fork.

## Syncing upstream

```bash
git switch thin
fork/sync-upstream.sh
```

The script merges `upstream/main`, deletes the removed paths again, regenerates the lockfile and
lists any conflicts left. Resolve them, typecheck, commit, then merge `thin` into `nexus`.

## Node

The repository needs the Node version in `package.json` `engines` (also written to
`.node-version`, which mise reads). Under an older Node, `vp i` silently skips native bindings
such as oxfmt's and the pre-commit hook fails.

## Identity

`packages/shared/src/forkBrand.ts` holds the names that let Nexus run beside an installed T3 Code:
the `nexus` CLI and desktop CLI shim, the `~/.nexus` data directory, the `Nexus` product name, the
`com.thenoakes.nexus` app id, the `nexus://` URL scheme, the desktop Chromium profile folder and the
background service's launchd label. Under the test runner it returns upstream's values, so upstream
tests pass unchanged. Linux-only names (desktop entry, executable, capture helpers) still use
upstream's.

"T3 Code" in copy becomes "Nexus" (and "T3 home" becomes "Nexus home") at build time, so upstream's source strings stay untouched:
`apps/web/vite/forkBrand.ts` for the web app, `scripts/lib/fork-brand-plugin.ts` for the bundled
server and desktop main process, and a replace over the staged package.json in
`scripts/build-desktop-artifact.ts` for packaged metadata and macOS permission prompts. Running
the server from source (dev) still prints upstream's name. Identifiers such as the `t3-code` MCP
server name are not copy and stay as upstream has them.

T3 Code's phone app is not offered (Settings, Welcome, settings search): it pairs through
`t3code://` links, which Nexus does not use.

## Icons

`fork/brand/icon-source.webp` is the source for every app and web icon. Run
`node fork/brand/export-icons.mjs` after changing it: it overwrites the files upstream's build
reads from `assets/` and `apps/web/public`, so no build code changes. Upstream's
`vp run icons:export` and `icons:check` work from its Icon Composer projects and do not apply to
this fork. After an upstream merge that touches those files, keep this fork's versions or re-run
the script.

`fork/brand/nexus-wordmark.svg` (DM Sans Medium, outlined, with the figure as the X) and
`fork/brand/nexus-x.svg` (the figure alone, traced from `x-figure-source.webp`) are the vector
marks. The web app inlines them: `NexusWordmark` in the sidebar and standalone pages, and the X in
upstream's `T3Wordmark`, so every place upstream shows its mark shows the figure.

## Theme

`packages/shared/src/forkTheme.ts` is the Nexus theme (dark plum, magenta accent, orange send
button, gold search highlights, with a light variant). It leads the built-in themes
(`packages/shared/src/themePalettes.ts`) and the settings list (`MAINTAINER_THEMES` in
`ThemeSettings.tsx`), and is the default when nothing is stored, following the system appearance:
`DEFAULT_THEME_SNAPSHOT` in `apps/web/src/hooks/useTheme.ts` and the boot script in
`apps/web/index.html`, which also carries its boot colours. Upstream's stock look is listed as
"Classic", since the build-time rename would otherwise show it as "Nexus".

## Usage data

Upstream sends pseudonymous product analytics to T3's ingest server and, with T3 Connect, relay
traces. Nexus defaults both off (`AnalyticsService.ts`, `isRelayTracingEnabled` in
`otelEnvironment.ts`). Set `T3CODE_TELEMETRY_ENABLED=1` on the server to turn them back on. Tests
keep upstream's default through `FORK_USES_UPSTREAM_IDENTITY`.

## Building the Mac app

Signed Nexus builds skip upstream's passkey setup (provisioning profile, Associated Domains), which
only serves T3's own sign-in. They sign with the hardened-runtime entitlements in
`scripts/lib/fork-mac-entitlements.ts`. The resource monitor needs Rust 1.85 or later.

Store notarization credentials once, using an app-specific password:

    xcrun notarytool store-credentials nexus-notary --apple-id <apple-id> --team-id 4DD68MB2CS

Then build the signed, notarized DMG into `release/`:

    APPLE_KEYCHAIN_PROFILE=nexus-notary node scripts/build-desktop-artifact.ts --platform mac --target dmg --arch arm64 --signed

Leave out `--signed` and the profile for an unsigned build.
