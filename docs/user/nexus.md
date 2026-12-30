# Nexus features

Nexus is a fork of T3 Code. Everything in the rest of this guide applies, except that the mobile apps are not offered and only Claude and Codex are available as providers. This page covers what Nexus adds. The screenshots show a made-up project.

## Build details and updates

Click the **Nexus** wordmark at the top of the sidebar to see your version, the T3 Code version it is based on, when your app was built, which commit it came from, and how many commits it is behind the `nexus` branch of the checkout it was built from. Hover a commit to read its whole message.

**Update** pulls the latest commits into that checkout, rebuilds the app and shows each stage as it goes. When the build is ready, choose **Restart now** to install it. If threads are running on this Mac, the button says **Restart anyway**, because restarting interrupts them. If a stage fails, the popover shows its output and offers **Retry**.

Update is available in the Mac app when the checkout is on the `nexus` branch with no uncommitted changes. Otherwise the popover says why it can't update. An app you downloaded has no checkout: choose **Open releases** to get a newer one, then replace the app.

A Nexus version is the date of its newest commit, such as `2026.12.30`. **Settings → About** and `nexus --version` show it too.

A Nexus server on another machine is updated by rebuilding it from its own checkout. `nexus update` and background-service installs don't work: Nexus releases contain only the Mac app.

## Report a problem

Run **Triage an issue** from the command palette, or `nexus triage` in a terminal. Your agent investigates on your machine and, if you approve, files the issue in the [Nexus repository](https://github.com/thenoakes/t3code/issues). Please don't report Nexus problems to T3 Code.

## Memory

The figure in the sidebar footer is how much memory Nexus and everything it started are using on this machine. The dot beside it follows macOS's memory pressure. Click it to see each thread's agent, terminal and browser tab, largest first, with **Stop** or **Close** to free memory. Use it to find an agent or tab that is holding memory you need back.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./images/nexus/memory-dark.webp" />
  <img src="./images/nexus/memory-light.webp" width="514" alt="The memory list above the sidebar footer: a total, macOS's memory pressure and swap, then Nexus, the processes it started and a thread's Claude agent with a Stop button" />
</picture>

## Git graph

The **Git graph** tab shows the history of the thread's checkout. Open it from the right panel's new-tab menu (`G`) or the command palette. It keeps itself up to date: commits, checkouts, fetches and branch changes appear as they happen, wherever they were made, including by agents in other worktrees and in your terminal. Use it to see where each thread's branch stands when several are in progress.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./images/nexus/git-graph-dark.webp" />
  <img src="./images/nexus/git-graph-light.webp" alt="A thread beside the Git graph tab, which shows uncommitted changes, a stash, local and remote branches, tags and merged pull requests" />
</picture>

- Click a commit to see its files as diffs. Cmd-click (Ctrl-click) a second commit to compare the two, and press `Enter` to open the comparison in the Diff panel.
- Branches checked out in other worktrees are marked, with the threads using them.
- The top row shows uncommitted changes. Right-click it to commit or stash them.
- Stashes sit just above the commit they were made on: all of them under **All**, and only the current branch's under **Current**. Click one to see its staged, unstaged and untracked files. Double-click or press `Enter` to pop it, or right-click to apply it, apply it in a new worktree thread, or drop it (**Undo** brings it back). If your uncommitted changes touch the same files, nothing is applied and you can stash them first or use a new thread instead. The archive button hides stashes.
- Right-click a branch to push it. The dialog shows how far ahead or behind the remote branch it is and offers a force push when they have diverged.
- Right-click a branch to rename or delete it, or a tag to delete it. Deleting asks first only when the ref is the last thing keeping its commits; either way, **Undo** on the notice brings it back. Branches checked out in a worktree can't be deleted.
- Right-click a commit to start a new thread in a worktree from it, create a branch or tag there, or copy its SHA, short SHA or message.
- **Reset current branch to here…** moves the thread's checkout to a commit. Press `S`, `M` or `H` for a soft, mixed or hard reset; the dialog says what a hard reset discards and warns when the thread's agent is working or the commits are already pushed. **Undo** on the confirmation puts the branch back.
- Pull request numbers (`#123`) and Linear keys of teams your connected Linear account reads (`ENG-123`) are links in commit messages; they open beside the thread.
- Search commit messages with `Cmd+F` (`Ctrl+F`), then `Enter` and `Shift+Enter` to step through matches.
- **Fetch all remotes** fetches and prunes every remote.

## GitHub

The **GitHub** tab (`I` in the new-tab menu) shows the repository's GitHub Actions runs. It starts with the ones that aren't on a pull request, such as deploys, releases and scheduled jobs; choose **All** to include the rest. **Latest per workflow** keeps a broken workflow in view however many runs came after it. It needs a GitHub remote and a GitHub account connected to Nexus.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./images/nexus/github-actions-dark.webp" />
  <img src="./images/nexus/github-actions-light.webp" width="539" alt="The GitHub tab with a failed nightly backup opened, showing its jobs, the end of the log and buttons to fix it in the thread or re-run it" />
</picture>

Click a run to see its jobs and, if it failed, the log up to the error. **Fix in this thread** puts the failure in the message box for you to send, and **Re-run failed jobs** runs them again.

Thread details shows a **GitHub Actions** section while a workflow outside pull requests is running or its last run failed within the past 30 days. Click one to open it in the tab. To hide the section, right-click the card and turn off **GitHub Actions**.

## Cleanup

The **Cleanup** tab (`C` in the new-tab menu) lists a repository's worktrees, local branches and stale pull requests, with what each holds that exists nowhere else, what uses it and how much disk it takes. Nexus decides nothing for you: remove items one at a time, and it warns before you lose uncommitted files or commits that aren't on a remote. **Fetch remotes** prunes deleted remote branches first, so merged and deleted branches show as such.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./images/nexus/cleanup-dark.webp" />
  <img src="./images/nexus/cleanup-light.webp" width="539" alt="The Cleanup tab listing four worktrees with their size, whether they are merged, and how many uncommitted files and unpushed commits each holds" />
</picture>

## Nexus tools

**Settings → Nexus tools** holds features that are only useful with a particular setup. Each has its own switch; while one is off, it does nothing and its parts of the app are hidden.

- **Code navigation** (on by default, but does nothing until you add a language server): Cmd-click (Ctrl-click) a symbol in the Diff, pull request and file tabs to go to its definition, or right-click to find its references. Agents in a thread can make the same lookups. Add a language server from the presets (TypeScript and JavaScript, Go, Rust, Python, Swift) or your own.

  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./images/nexus/code-navigation-dark.webp" />
    <img src="./images/nexus/code-navigation-light.webp" alt="A TypeScript file with a list of the six references to its Tide type, in two files" />
  </picture>

- **Folder environments** (on by default): agents and language servers get the tool versions your shell picks in their folder, so a project pinned to a Node version with mise, fnm or nvm gets that Node. Nexus runs your login shell once in the folder and once in your home folder, and applies what differs. When a folder changes anything, an **env** chip in the thread header lists the changes; it shows **env !** when reading the folder failed or took more than 10 seconds. Fish and POSIX shells on macOS and Linux are supported.
- **Server hub**: connects to a local server hub, a separate program that runs a project's dev servers in any checkout. It adds a **Dev clients** tab for starting, stopping and opening them, shows on each thread how many are running, and gives agents the hub's tools.
- **Tab headers**: send your own request headers from browser tabs, with a value per tab. See [Browser tab labels, headers and comparisons](./browser-tabs.md).
- **Sign-in checks**: warns above the composer when you are signed out of a tool agents need, such as `gcloud`. A check is a command that exits with 0 while you are signed in; it runs on the server when you come back to the app, at most every 15 minutes, and **Sign in** runs your sign-in command in the thread's terminal.
- **Breakpoints**: one-click widths either side of each CSS breakpoint while a browser tab's device toolbar is on. See [Browser tab labels, headers and comparisons](./browser-tabs.md).

## Smaller changes

- **Pull requests as drafts**: **Settings → Project defaults → Open pull requests as drafts** makes pull requests that Nexus or an agent opens start as drafts. Projects can override it.
- **Predicted prompts**: with predict next prompt on, pressing `Tab` twice quickly sends the suggestion.
- **Worktree folders** are named from the thread's first message.
- **No usage data**: Nexus never sends product analytics or relay traces.
- **Nexus theme**: the default theme, with a light variant. T3 Code's own look is listed as **Classic** in **Settings → Appearance**.
