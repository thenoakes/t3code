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
| Mobile apps (React Native and Nitro), their scripts and skill         | Deleted (`fork/removed-paths.txt`)                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Marketing site                                                        | Deleted                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| GitHub Actions workflows, composite actions and workflow-only scripts | Deleted. `.github/scripts/ci-changes.cjs` stays because `vp run check:changed` imports it. Nexus has its own workflow, see [Continuous integration](#continuous-integration).                                                                                                                                                                                                                                                                                                              |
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
the desktop preview's annotation stylesheet, and lists any conflicts left. Resolve them, type-check, commit. Then make a temporary branch from
`nexus` in the same worktree, run `fork/merge-thin.sh` on it, type-check it, and fast-forward `nexus` to it from
wherever `nexus` is checked out (`git merge --ff-only <branch>`). Push both `thin` and `nexus`
straight away: the script refuses to start while either local branch is missing commits from
origin, so a sync on another machine builds on the pushed one instead of beside it.

Generated files conflict on most `nexus` merges, so `fork/merge-thin.sh` takes `thin`'s side and
regenerates them: the lockfile, the annotation stylesheet, `en.json` (the only catalog used) and
`apps/server/src/provider/agentContextBudget.json`, which it sets to what
`AgentContextBudget.test.ts` measures. If it lists other conflicts, resolve them and run it again.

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
the script. It also builds `Assets.car`, which macOS 26 and newer use instead of the `.icns` (needs
Xcode 26). When upstream adds a new file of artwork it merges without a conflict and shows T3's
logo, so check new files under `assets/` after a merge.

`fork/brand/nexus-wordmark.svg` (DM Sans Medium, outlined, with the figure as the X) and
`fork/brand/nexus-x.svg` (the figure alone, traced from `x-figure-source.webp`) are the vector
marks. The web app inlines them: `NexusWordmark` in the sidebar and standalone pages, and the X in
upstream's `T3Wordmark`, so every place upstream shows its mark shows the figure. The Nexus tools
settings page uses the X as its sidebar icon.

## Nexus features

The features Nexus adds are described for users in [docs/user/nexus.md](docs/user/nexus.md) and
for maintainers, with what the code alone does not explain, in
[docs/internals/nexus.md](docs/internals/nexus.md).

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
traces. Nexus locks both off (`AnalyticsService.ts`, `isRelayTracingEnabled` in
`otelEnvironment.ts`). No setting or environment variable turns them back on. Tests
keep upstream's default through `FORK_USES_UPSTREAM_IDENTITY`.

## Version

Nexus's version is the date of the commit it was built from, such as `2026.12.30`
(`scripts/lib/fork-version.ts`), so there is nothing to bump and nothing for a merge to conflict on.
The commit tells two builds from one day apart. Builds without Git, and servers run from source,
have none. The bundler writes it into `NEXUS_VERSION` in `packages/shared/src/forkBrand.ts`.

It is for display only: the wordmark popover, Settings → About, the About panel, Finder,
`nexus --version`, triage reports, and `nexusVersion` on a server's descriptor. The manifests keep
upstream's version, and every comparison uses that: client and server skew, who may open the
database, update tracks, and the `t3` release an SSH environment runs. Do not write the Nexus
version into a manifest.

## Links and updates

`FORK_REPOSITORY` in `forkBrand.ts` is where releases and issues are looked for, so `nexus update`,
background-service installs and triage never reach T3 Code's. Nexus releases carry only the
Mac app, so the first two stop with an error instead of installing upstream over Nexus's data.
`apps/server/src/fork/triagePlaybook.ts` rewrites upstream's triage playbook for Nexus. SSH
environments still run upstream's `t3` release in `~/.t3` on the host, because Nexus has no archives
to send there. Links to T3's documentation, privacy policy and services stay as they are.

## Continuous integration

`.github/workflows/nexus.yml` runs on pushes and pull requests to `nexus`: the workspace check, the
unit tests that differ from `thin`, and an unsigned Apple silicon build. It holds no secrets and
uses only standard runners, which are free while the repository is public. The
daily upstream sync pushes its merge to `sync/nexus` first and moves `nexus` only once this passes
there. Other pushes to `nexus` are not blocked, and signed releases are still built locally. The workflow exists on `nexus`
only, because `fork/sync-upstream.sh` deletes `.github/workflows` from `thin`.

## Publishing a release

`fork/release-mac.sh` builds a signed, notarized DMG in `release/public/<tag>`, checks that macOS
accepts it and that it holds neither this Mac's home folder path nor a secret from `.env`. With
`--draft` it also uploads the DMG to a draft GitHub release, which only becomes public, and only
then gets its tag, when published on GitHub.

- Tags are `nexus-<version>`, with `-2` and so on for later releases on one day. A `v` prefix would
  make `nexus update` and triage take the tag for a command-line release.
- `NEXUS_RELEASE=1` leaves the checkout's path out of the app, so its popover offers the releases
  page instead of Update.
- Apple silicon only: an Intel build needs the `x86_64-apple-darwin` Rust target, which Homebrew's
  Rust does not include.
- `fork/brand/dmg-background.svg` replaces upstream's installer artwork, which shows T3's logo.

## Building the Mac app

**Install Nexus** in the project's scripts menu (`fork/install-mac.sh`) builds a signed app from
the current checkout and replaces `/Applications/Nexus.app`. A detached helper quits Nexus, swaps
the app and reopens it, because quitting Nexus ends the terminal the script runs in. Quitting stops
any agent turn in progress. The helper logs to `~/Library/Logs/Nexus/install.log`. It swaps the
bundle's `Contents`, so installing over an existing app needs no admin rights; the first install
into `/Applications` does. The resource monitor needs Rust 1.95 or later.

It signs with a Developer ID Application identity when the keychain has one and otherwise builds
unsigned (signed ad hoc), which runs on this Mac without the in-app browser's passkeys;
`--unsigned` forces that.

Options: `--skip-build` installs the newest build in `release/`. `--no-swap` stops once the build
is unpacked and verified and prints `NEXUS_STAGED=<dir>`; `--swap-staged <dir>` later quits Nexus
and installs it. `--notarize` also notarizes, which only matters for sharing the app with other
Macs.

A build for this Mac alone skips the zip (`--target dir`) and Apple's signing timestamps
(`NEXUS_CODESIGN_TIMESTAMP=none`, read by `scripts/sign-macos.ts`), which only notarization needs:
together they took about three of the four minutes. `--notarize` keeps both.

Signed Nexus builds skip upstream's passkey sign-in setup (Associated Domains for T3's Clerk,
which only trusts T3's app) and sign with `scripts/lib/fork-mac-entitlements.ts`. The in-app
browser's passkeys still need a Developer ID provisioning profile for `com.thenoakes.nexus`; set
`T3CODE_MACOS_PROVISIONING_PROFILE` (path to it) and `T3CODE_APPLE_TEAM_ID` in `.env`. Touch ID
passkeys follow from the profile; system passkeys (iCloud Keychain) also need Apple's "Web Browser
Public Key Credential Requests" capability on the App ID. The build log says which are enabled.

### Update from the app

The sidebar wordmark opens a popover in the desktop app (`apps/desktop/src/fork/NexusBuild.ts`,
`NexusBuildPopover.tsx`): when the build was made, how many commits behind the checkout's `nexus`
branch and `origin/nexus` it is, and an Update button. Builds record their checkout in the app's
`package.json`; Update needs that checkout on `nexus` with no uncommitted changes, and is offered
on macOS only.

Update fast-forwards `nexus` and `thin` from `origin` and `main` from `upstream`, stopping if
`nexus` has diverged from `origin/nexus`, then runs `install-mac.sh --no-swap`. The desktop
process reads the script's output line by line, writing it to `~/Library/Logs/Nexus/build.log`,
and moves through the popover's stages when it sees the lines the script and
`scripts/build-desktop-artifact.ts` print at each step (`PHASE_MARKERS`); rewording those lines
means updating the markers. When the build is ready the popover offers Restart now, warning how
many threads on this app's own servers would be interrupted, and Restart runs
`install-mac.sh --swap-staged`. A failure shows its stage and the last lines of output.

`scripts/personal/nexus-sync` puts this Mac's app and a remote Nexus server
(`scripts/personal/nexus-deploy`) on the same commit. It builds and installs the app with that
commit's `install-mac.sh`, from its own clone, so it needs a commit pushed after `--no-swap`
existed.

Notarizing needs credentials stored once, with an app-specific password:

    xcrun notarytool store-credentials nexus-notary --apple-id <apple-id> --team-id <team-id>
