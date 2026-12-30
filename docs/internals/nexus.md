# Nexus features: internals

What a maintainer needs to know about the features Nexus adds to T3 Code, beyond what the code
shows. How the fork is kept in step with upstream, its identity and how the Mac app is built are
in [FORK.md](../../FORK.md); what each feature does for a user is in
[docs/user/nexus.md](../user/nexus.md).

Edits to upstream files carry `Fork:` comments (`git grep "Fork:"`); keep them when resolving
merge conflicts.

## Adding a feature

Upstream churn costs little where Nexus only adds lines, and a lot where it rewrites them. Put the
logic in a Nexus file and reach it from one added line. Do not wrap upstream JSX: it re-indents the
block, so every later upstream change inside conflicts. These places already have that one line:

- Settings search rows: `apps/web/src/components/settings/nexusSettingsRows.ts`.
- Server settings: `packages/contracts/src/forkSettings.ts`.
- RPCs: `packages/contracts/src/forkRpc.ts`, handled in `apps/server/src/fork/NexusWsRpc.ts`.
- Server services: `apps/server/src/fork/NexusLayers.ts`.
- Right-panel tabs: [Right-panel tabs](#right-panel-tabs).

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

## Folder environments

A Nexus tool, on unless turned off. The desktop app captures the user's login shell environment
once at startup, outside any project, and every process the server starts inherits it, so a
version manager that switches tools by folder (mise, fnm, nvm auto-use) gives
every agent the home folder's versions. `apps/server/src/folderEnvironment/` runs the login shell
in the thread's folder and at home, and agents (through the runtime policy's `environment`, the
same path as the forge's `GH_TOKEN`) and language servers get what differs. The contract is
`packages/contracts/src/folderEnvironment.ts`; the thread header chip is
`apps/web/src/components/chat/FolderEnvironmentChip.tsx`.

What the code alone does not explain:

- Comparing against a home capture, rather than taking the folder's whole environment, keeps the
  profile's own setup and the server's variables out. PATH is applied as a change to the PATH the
  process would get: added folders first, removed ones dropped.
- The output must be the same capture after capture: Claude starts a new process whenever its
  runtime policy's variables change. Variables that differ between two home captures, such as
  mise's `__MISE_SESSION` and prompt session ids, are dropped. The two run a second apart, as
  time-stamped values match when run together.
- A thread's start waits at most 3 seconds for a folder's first capture, then starts without it.
  Captures are kept per folder and refreshed in the background after 5 minutes; a failed refresh
  keeps the last good changes in use.
- Shims-based managers (asdf, pyenv, Volta) need none of this but are unaffected by it. Not built
  yet: direnv, which acts only at the prompt and so needs `direnv export json`.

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

## GitHub tab

The GitHub tab lists a repository's Actions runs, leading with those no pull request shows, such as
deploys and scheduled jobs. The GitHub Actions block in thread details reads the same state.

What the code alone does not explain:

- The runs come from the GitHub driver (`workflowRuns` in `packages/source-control-core`'s driver
  interface), not from a client of their own: the driver holds the sign-in and quota reserve that
  every GitHub read must share.
- The server polls only while a client watches. It revalidates with ETags, since a 304 spends no
  quota, so keep new reads on the polled path revalidated too.
- GitHub links a run to any open pull request from its branch, including one opened from the
  default branch. Runs on the default branch therefore count as outside pull requests.
- GitHub's run list can be filled by pull request runs alone in a busy repository, so when there is
  a second page, other events are also read on their own.
- A job log ends with clean-up steps, so the excerpt ends at the last error, not at the end.

Not built yet: releases, deployments and approving them, starting a workflow by hand, and agent
tools for runs outside a pull request.

## Nexus RPCs

Every RPC Nexus adds is declared in its feature's contract file, as the Git graph's are in
`packages/contracts/src/gitGraph.ts`: a `*_WS_METHODS` object, a `*_RPCS` list and a
`*_RPC_POLICIES` table giving each method its scope, whether clients also check that scope before
offering the action (`guarded`), and its instrumentation aggregate. `forkRpc.ts` combines the
features, and upstream's `WS_METHODS`, `WsRpcGroup`, `CLIENT_GUARDED_RPC_SCOPES`,
`RPC_REQUIRED_SCOPES` and `RPC_AGGREGATES` each take the result in one line. The handlers are in
`apps/server/src/fork/NexusWsRpc.ts`, a group of their own beside upstream's; handlers are matched
to requests by method alone, so that group needs none of the server group's middleware.

To add an RPC, add it to those three in the feature's contract file, give its service a method,
and add the handler to `NexusWsRpc.ts`. A new feature also adds its three exports to `forkRpc.ts`.
A streaming RPC also joins `EnvironmentSubscriptionRpcTag` in `packages/client-runtime/src/rpc/client.ts`;
otherwise no upstream file changes.
