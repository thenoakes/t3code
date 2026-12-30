<p align="center">
    <img src="./assets/prod/t3-black-web-icon-192x192.png" width="80" height="80" alt="Nexus logo" />
</p>

<h1 align="center">Nexus</h1>

<p align="center">Agent thread manager</p>

Nexus is an unofficial personal fork of [T3 Code](https://github.com/pingdotgg/t3code), an open-source app for running coding agents. It drives the Claude Code and Codex CLIs you already have installed, so you bring your own subscription, and gives them one interface for threads, worktrees, diffs, pull requests and a built-in browser.

It stays close to upstream and takes its changes daily. On top it removes what this fork doesn't use and adds tools for working on many branches at once. It is built and used on a Mac; it is shared in case it is useful to someone else, not as a supported product. It is not affiliated with, endorsed by or maintained by T3 Tools, Inc.

## What Nexus adds

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/user/images/nexus/git-graph-dark.webp" />
  <img src="./docs/user/images/nexus/git-graph-light.webp" alt="A thread beside the Git graph tab, which shows uncommitted changes, a stash, local and remote branches, tags and merged pull requests" />
</picture>

- **Git graph**: a history graph of each thread's checkout, with commit diffs, comparisons, push, search and the worktrees each branch is checked out in.
- **Cleanup**: what each worktree, branch and stale pull request holds that exists nowhere else, and how much disk it takes, so you can decide what to remove.
- **GitHub Actions**: a repository's workflow runs, including deploys, releases and scheduled jobs that no pull request shows, with the log of a failed run.
- **Memory**: how much memory each thread's agent, terminal and browser tab uses, in the sidebar.
- **Code navigation**: go to definition and find references in diffs and files, for you and for agents. You add a language server for each language.
- **Folder environments**: agents get the tool versions your shell picks in the project's folder, such as a Node version pinned with mise, fnm or nvm.
- **Browser tools**: tab labels and two tabs side by side with linked sizes. Per-tab request headers and breakpoint widths are off by default.
- **Update from the app**: rebuild from your checkout, see each stage, restart when you choose.
- **Optional tools** for particular setups, off by default: a local dev-server hub and sign-in checks for the CLIs agents rely on.
- **No usage data** is ever sent. Nexus has its own name, icon, theme and data folder (`~/.nexus`), so it runs beside an installed T3 Code.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/user/images/nexus/cleanup-dark.webp" />
    <img src="./docs/user/images/nexus/cleanup-light.webp" width="49%" alt="The Cleanup tab listing four worktrees with their size, whether they are merged, and how many uncommitted files and unpushed commits each holds" />
  </picture>
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/user/images/nexus/github-actions-dark.webp" />
    <img src="./docs/user/images/nexus/github-actions-light.webp" width="49%" alt="The GitHub tab with a failed nightly backup opened, showing its jobs, the end of the log and buttons to fix it in the thread or re-run it" />
  </picture>
</p>

See [Nexus features](docs/user/nexus.md) for how to use them. The screenshots show a made-up project.

## What it removes

The mobile apps, the marketing site and translations other than English. Providers other than Claude and Codex are switched off. See [FORK.md](FORK.md) for the details.

## Download (macOS)

Get the newest DMG from [Releases](https://github.com/thenoakes/t3code/releases), open it and drag Nexus into Applications. It is signed and notarized, and needs a Mac with Apple silicon and Claude Code or Codex installed and signed in. To update, download a newer release and replace the app.

If there is no release yet, or you have an Intel Mac, build it yourself.

## Build and install (macOS)

You need [Vite+](https://viteplus.dev/guide/) (`vp`, which provides the pinned Node version), [Rust](https://rustup.rs) 1.95 or later, and Claude Code or Codex installed and signed in.

```bash
git clone https://github.com/thenoakes/t3code.git nexus && cd nexus
vp i
sh fork/install-mac.sh
```

The script builds the app from your checkout and installs it as `/Applications/Nexus.app`, quitting and reopening Nexus if it is running. It signs the app with your Developer ID if your keychain has one; without one the app is unsigned, which runs on your Mac but leaves out the in-app browser's passkeys. After that, the **Update** button in the Nexus wordmark's popover keeps it current from the `nexus` branch.

To run from source instead, use `vp run dev` (web) or `vp run dev:desktop` (desktop app), as for upstream: see [docs/operations/00_development.md](docs/operations/00_development.md).

A Nexus version is the date of the commit it was built from, such as `2026.12.30`.

## Documentation

- [Nexus features](docs/user/nexus.md) — what Nexus adds and how to use it.
- [User guide](docs/user/README.md) — upstream's guide, which applies to everything else.
- [FORK.md](FORK.md) — how the fork tracks upstream, its identity and how the Mac app is built.
- [Nexus internals](docs/internals/nexus.md) — what a maintainer needs to know about each feature.

## License

MIT, as upstream. The license covers the source code, not T3 Code's name or branding; see [TRADEMARK.md](TRADEMARK.md). Nexus uses its own name and icon for that reason.
