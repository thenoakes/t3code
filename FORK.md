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
lists any conflicts left. Resolve them, type-check, commit. Then merge `thin` into a temporary
branch made from `nexus` in the same worktree, type-check it, and fast-forward `nexus` to it from
wherever `nexus` is checked out (`git merge --ff-only <branch>`). Push both `thin` and `nexus`
straight away: the script refuses to start while either local branch is missing commits from
origin, so a sync on another machine builds on the pushed one instead of beside it.

Generated files conflict on most `nexus` merges. Take `thin`'s side, then regenerate: the
translation catalogs with `vp run i18n:generate` in `apps/web` (only `en.json` is used), and
`apps/server/src/provider/agentContextBudget.json` by setting it to what
`AgentContextBudget.test.ts` measures.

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
upstream's `T3Wordmark`, so every place upstream shows its mark shows the figure. The Nexus tools
settings page uses the X as its sidebar icon.

## Nexus tools

Settings → Nexus tools (`/settings/features`) is the home for settings Nexus adds. It holds Nexus
features that are useful only with a particular setup, so they stay out of the way of anyone without
it. Each is one section on that page
(`OptionalFeaturesSettingsPanel.tsx`): a switch stored as a flat `<feature>Enabled` server setting,
with the feature's own settings, ordinary top-level keys, shown only while it is on. Off means
inert everywhere: the server does no work for it, its UI and agent tools are hidden. A link to
`/settings/labs#<id>` for a row that moved here is redirected.

## Server hub

A Nexus tool, off by default: Settings → Nexus tools → Server hub. A server hub is a
local daemon that runs a project's dev servers in any checkout, on its own port and origin, and
signs them in. It is built separately; its HTTP API v1 is the only contract. Nexus names it
generically everywhere, and only lists, starts, stops and opens what it has. Turning the feature
on adds a Dev clients right-panel tab and writes a `server-hub` entry into MCP settings, so agents
get the hub's tools and a project or thread can still turn them off.

What the code alone does not explain:

- Only the server (`apps/server/src/serverHub/`) calls the hub. It sends no `Origin`, which the hub
  accepts, so no CORS setup is needed, and clients read one shared state over the existing channel.
  The hub's URLs are `*.localhost`, which resolve only on its machine, so Open is disabled for a
  client that is not on it.
- State is the hub's status, replaced whole on each event. It leaves out fields that change on
  every request (last used, open connections), so an idle hub sends clients nothing. The watcher
  runs only while a client is subscribed, uses `/api/events` when the hub lists `events`, and polls
  `/api/status` otherwise, every 2 seconds while anything is starting or a start is in flight.
- A hub without `/api/info` is treated as v1 with no features, so each later feature turns on
  without a change here.
- `serverHubSettingsPatch` in `packages/contracts/src/serverHub.ts` is the one place the switch,
  the URL and the MCP entry are kept in step.
- With Settings → Server hub → Hub command set, the server runs the hub itself. Unlike the watcher,
  this runs for the server's whole life, but only while nothing answers at the hub URL, so a hub
  the user started themselves is left alone. The command runs through the shell from the home
  folder in its own process group. Quitting the server, clearing or changing the command, or
  turning the feature off stops that group, along with any dev servers the hub runs. When the
  command exits, its last line of output replaces the connection error, and it starts again
  10 seconds later.
- `apps/server/src/serverHub/testing/fakeServerHub.ts` is a fake hub built from the API, for tests
  and UI work: `node apps/server/src/serverHub/testing/fakeServerHub.ts [port]`.

- The hub's identity page opens in a frame (`ServerHubIdentityDialog`) from the default identity
  row's Change and each row's Change user. It closes on a `done` message from the hub's own origin
  whose `type` matches Settings → Server hub → Sign-in message type, which defaults to a generic
  name so a hub's own string stays in the user's settings, not in the code. The change shows on the
  server's next page load, so the dialog only tells the user to reload.
- New worktrees reach the hub through `GitWorkflowService.createWorktree`, the one place the
  thread-launch, task-folder and worktree-MCP paths share. It asks the hub to prepare them in the
  background, only when the hub lists `prepareWorktree`, and logs failures at debug level.
- A thread row shows how many servers run in its checkout, red when one failed and amber while one
  starts. It subscribes to the hub only while the feature is on.

## Code navigation

A Nexus tool, on unless turned off. Settings → Nexus tools → Code navigation sets up
language servers, globally for now. While it is off, no server starts and agents are not offered
`t3_code_lookup`. With one set up,
Cmd-click (Ctrl-click) on a symbol in the Diff panel, the pull request Code tab or the File tab goes
to its definition, right-click also finds references, and holding Cmd underlines a symbol once the
server has found its definition. Agents in a thread get the same lookups through the
`t3_code_lookup` MCP tool. The server side is `apps/server/src/languageServer/`, the wire contract
`packages/contracts/src/languageServer.ts`, the client `apps/web/src/components/codeNavigation/`
and the tool `apps/server/src/mcp/toolkits/codeNavigation/`. Edits to upstream files carry
`Fork:` comments.

What the code alone does not explain:

- A project can be one folder of a monorepo while its diffs cover the whole repository. Files
  outside the project folder are looked up with the repository root as the server's workspace.
- Pull request patches are partial and the checkout may be on another branch, so lookups send
  the head's full file, fetched with the Code tab's own loader. A file that can't be fetched is
  not looked up rather than asked about the wrong text.
- Results outside the workspace, such as `node_modules`, open read-only in the File tab by
  absolute path, which upstream's File tab already supports. The pull requests page has no
  thread and so no File tab; results there open in the preferred editor.
- The TypeScript preset finds `tsserver` in the nearest `node_modules` up the tree, or the first
  `tsserver` on PATH that resolves to a real install; version-manager shims (mise) don't.
- The tool's text is counted in `apps/server/src/provider/agentContextBudget.json`. After an
  upstream merge, re-measure it with `AgentContextBudget.test.ts` rather than taking upstream's
  numbers. Its eval cases are `evals/mcp-tool-use/cases/code-navigation.ndjson`.

Not built yet: per-project server settings, and showing a server's status (starting, loading,
failed) in the panes that use it.

## Tab headers

A Nexus tool, off by default: Settings → Nexus tools → Tab headers. The user defines
request headers (name, a keyword of up to 10 characters, an icon, and the hosts it goes to), and
each browser tab can send its own value for them, set from chips beside its address bar. The
contract is `packages/contracts/src/tabHeaders.ts`; edits to upstream files carry `Fork:` comments.

What the code alone does not explain:

- A tab's values live on its server snapshot by header id, so they follow the tab to every client
  and into tabs its page opens. Names and hosts are looked up from the definitions when a request
  goes out, so editing a definition changes every tab at once and deleting one drops its values.
- Desktop tabs add headers in the session's single `onBeforeSendHeaders` listener, shared with the
  client-hint rewrite, because Electron allows one per session. The web resolves a tab's headers
  and hands them to the desktop through `setHeaders`. Server tabs use a Playwright `page.route`
  that is installed only while the tab has headers, since routing intercepts every request.
- A guest starts loading before it registers, so a desktop tab with headers reloads once on
  registration, and either runtime reloads when its headers change.
- `apps/web/src/browser/tabHeaderSuggestions.ts` offers values by header name: recent values,
  values other tabs use, and any source a panel registers with `registerHeaderValueSource`.
  `rememberHeaderValue` adds to the recents from anywhere a value is applied.

Not built yet: agent tools for setting a tab's headers.

## Side-by-side browsers and breakpoints

A maximized panel can show two browser tabs at once, optionally linking their viewport sizes. The
Breakpoints Nexus tool (off by default) adds a strip of one-click widths either side of each
user-defined CSS breakpoint, shown while a tab's device toolbar is on and above a linked split.
The breakpoint contract is `packages/contracts/src/browserBreakpoints.ts`.

What the code alone does not explain:

- The split lives in the right panel store (`splitSurfaceId`, `splitFocus`, `splitViewportsLinked`)
  and only takes effect while the panel is maximized; the active surface is the left side. Picking a
  browser tab while the right side has focus replaces the right side.
- A desktop page's clicks never reach the panel's DOM, so `HostedBrowserWebview` announces guest
  presses on the preview action bus and the split moves focus to that side. Panel shortcuts act on
  the focused side only.
- `commitBrowserViewportChange` resizes both tabs of a linked split, so every resize path (handles,
  keys, presets, device toolbar, breakpoint strip) follows. A drag in progress is mirrored live on
  the other side through `useMirroredViewportDragStore`.

## Memory indicator

The figure in the sidebar footer is how much memory Nexus and everything it started are using on
this machine, with a dot that follows macOS's own memory pressure level. Its popover lists each
owner, largest first: each thread's agent, each terminal, each browser tab, the app itself, and
process trees the server started that nothing claimed. Agents offer Stop (upstream's force stop,
which ends the agent's process) and terminals and tabs offer Close, through upstream's own actions.

What the code alone does not explain:

- Upstream ties processes to threads only on Linux, through each agent's control group. Nexus
  keeps a process-owner registry (`apps/server/src/resourceTelemetry/ProcessOwners.ts`) that the
  Claude adapter, the Codex app-server and the terminal manager claim pids in as they spawn.
  `buildMemoryReport` gives every other process to its nearest claimed ancestor.
- The report samples every 30 seconds, only while a client shows the figure, with a one-off
  `refresh`. The live telemetry stream behind the diagnostics page samples every second and is
  too heavy to keep on for a sidebar figure.
- Memory is macOS's physical footprint, as Activity Monitor shows, read by the resource monitor
  (`native/resource-monitor`). The server prefers a release build of the monitor over a debug
  one, so after changing it, rebuild with `cargo build --release` or a stale build stays in use.
- The desktop app names the renderer behind the main window and each tab in every telemetry
  sample (`PreviewManager.rendererSurfaces`), so renderers are attributed without the
  diagnostics page open.

`packages/shared/src/forkTheme.ts` is the Nexus theme (dark plum, magenta accent, orange send
button, gold search highlights, with a light variant). It leads the built-in themes
(`packages/shared/src/themePalettes.ts`) and the settings list (`MAINTAINER_THEMES` in
`ThemeSettings.tsx`), and is the default when nothing is stored, following the system appearance:
`DEFAULT_THEME_SNAPSHOT` in `apps/web/src/hooks/useTheme.ts` and the boot script in
`apps/web/index.html`, which also carries its boot colours. Upstream's stock look is listed as
"Classic", since the build-time rename would otherwise show it as "Nexus".

## Right-panel tabs

Nexus's own right-panel tabs, such as the Git graph, go through a small registry so upstream's
panel code is edited only once. `apps/web/src/nexusPanelKinds.ts` lists their ids; each is a
single tab whose id is its kind. `apps/web/src/components/nexusPanels/registry.tsx` gives each
one its label, icon, new-tab shortcut letter, command-palette search terms and its content,
which loads on demand and receives the thread and its folder.

To add a tab, add its id to `NEXUS_PANEL_KINDS` and an entry to `NEXUS_PANELS`. The new-tab
menus, tab titles and icons, closed-tab restore and the command palette pick it up from there.
The hooks in upstream files (`rightPanelStore.ts`, `closedViewStore.ts`, `RightPanelTabs.tsx`,
`RightPanelSurfaceContent.tsx`, `ChatView.tsx`, `CommandPalette.tsx`) are marked `Fork:`; keep
them when resolving merge conflicts there.

A tab that needs data from the server adds its own calls the way the Git graph does: schemas in
`packages/contracts/src/gitGraph.ts`, a service in `apps/server/src/gitGraph/`, and its methods
listed in `ws.ts`, `RpcAuthorization.ts` and `RpcInstrumentation.ts`.

## Usage data

Upstream sends pseudonymous product analytics to T3's ingest server and, with T3 Connect, relay
traces. Nexus defaults both off (`AnalyticsService.ts`, `isRelayTracingEnabled` in
`otelEnvironment.ts`). Set `T3CODE_TELEMETRY_ENABLED=1` on the server to turn them back on. Tests
keep upstream's default through `FORK_USES_UPSTREAM_IDENTITY`.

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
