# Nexus features

Nexus is a fork of T3 Code. Everything in the rest of this guide applies, except that the mobile apps are not offered and only Claude and Codex are available as providers. This page covers what Nexus adds.

## Build details and updates

Click the **Nexus** wordmark at the top of the sidebar to see when your app was built, which commit it came from, and how many commits it is behind the `nexus` branch of the checkout it was built from. Hover a commit to read its whole message.

**Update** pulls the latest commits into that checkout, rebuilds the app and shows each stage as it goes. When the build is ready, choose **Restart now** to install it. If threads are running on this Mac, the button says **Restart anyway**, because restarting interrupts them. If a stage fails, the popover shows its output and offers **Retry**.

Update is available in the Mac app when the checkout is on the `nexus` branch with no uncommitted changes. Otherwise the popover says why it can't update.

## Memory

The figure in the sidebar footer is how much memory Nexus and everything it started are using on this machine. The dot beside it follows macOS's memory pressure. Click it to see each thread's agent, terminal and browser tab, largest first, with **Stop** or **Close** to free memory.

## Git graph

The **Git graph** tab shows the history of the thread's checkout. Open it from the right panel's new-tab menu (`G`) or the command palette.

- Click a commit to see its files as diffs. Cmd-click (Ctrl-click) a second commit to compare the two, and press `Enter` to open the comparison in the Diff panel.
- Branches checked out in other worktrees are marked, with the threads using them.
- The top row shows uncommitted changes. Right-click it to commit or stash them.
- Right-click a branch to push it. The dialog shows how far ahead or behind the remote branch it is and offers a force push when they have diverged.
- Search commit messages with `Cmd+F` (`Ctrl+F`), then `Enter` and `Shift+Enter` to step through matches.
- **Fetch all remotes** fetches and prunes every remote.

## Cleanup

The **Cleanup** tab (`C` in the new-tab menu) lists a repository's worktrees, local branches and stale pull requests, with what each holds that exists nowhere else, what uses it and how much disk it takes. Nexus decides nothing for you: remove items one at a time, and it warns before you lose uncommitted files or commits that aren't on a remote. **Fetch remotes** prunes deleted remote branches first, so merged and deleted branches show as such.

## Nexus tools

**Settings → Nexus tools** holds features that are only useful with a particular setup. Each has its own switch; while one is off, it does nothing and its parts of the app are hidden.

- **Code navigation** (on by default): Cmd-click (Ctrl-click) a symbol in the Diff, pull request and file tabs to go to its definition, or right-click to find its references. Agents in a thread can make the same lookups. Add a language server from the presets (TypeScript and JavaScript, Go, Rust, Python) or your own.
- **Server hub**: connects to a local server hub, a separate program that runs a project's dev servers in any checkout. It adds a **Dev clients** tab for starting, stopping and opening them, shows on each thread how many are running, and gives agents the hub's tools.
- **Tab headers**: send your own request headers from browser tabs, with a value per tab. See [Browser tab labels, headers and comparisons](./browser-tabs.md).
- **Sign-in checks**: warns above the composer when you are signed out of a tool agents need, such as `gcloud`. A check is a command that exits with 0 while you are signed in; it runs on the server when you come back to the app, at most every 15 minutes, and **Sign in** runs your sign-in command in the thread's terminal.
- **Breakpoints**: one-click widths either side of each CSS breakpoint while a browser tab's device toolbar is on. See [Browser tab labels, headers and comparisons](./browser-tabs.md).

## Smaller changes

- **Pull requests as drafts**: **Settings → Project defaults → Open pull requests as drafts** makes pull requests that Nexus or an agent opens start as drafts. Projects can override it.
- **Predicted prompts**: with predict next prompt on, pressing `Tab` twice quickly sends the suggestion.
- **Worktree folders** are named from the thread's first message.
- **No usage data**: Nexus sends no product analytics or relay traces unless the server runs with `T3CODE_TELEMETRY_ENABLED=1`.
- **Nexus theme**: the default theme, with a light variant. T3 Code's own look is listed as **Classic** in **Settings → Appearance**.
