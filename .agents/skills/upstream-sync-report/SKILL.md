---
name: upstream-sync-report
description: Report the result of an upstream sync (upstream/main into thin, thin into nexus) as a glanceable status card. Use at the end of every sync run, finished or stopped early.
---

# Upstream sync report

The report is a card drawn inline in the thread. Its job is a verdict the user reads in one glance, then the exact next actions, then the evidence.

## 1. Pick the verdict

Exactly one, the first that matches:

- **`broke`**: `nexus` was not pushed (stopped early, push rejected, merge aborted), or anything is left for the user to clean up (a worktree kept for inspection, a half-finished branch). Headline names what stopped it: "Stopped: upstream redesigned the tab header Nexus extends".
- **`aware`**: both branches pushed, and at least one of: a judgement call beyond the sync prompt's clear rules, Nexus code rewritten, a new upstream package or app accepted, a step done differently from the prompt (a workaround), or `thin` pushed without `nexus`. Headline counts the items: "Synced, 2 things to be aware of".
- **`ok`**: both pushed, nothing above. Headline: "Synced cleanly". When upstream had nothing new: "Nothing to sync".

## 2. Fill the card

Read [card.html](card.html) and replace the whole `report` object (it holds an example run) with this run's facts. Leave the rest of the file as it is.

- `status`: the verdict. `date`: today. `branches`: short SHAs before and after for `thin` and `nexus`; `to: null` for a branch not pushed.
- `next`: the user's actions in order, most urgent first. HTML is allowed here, so wrap commands in `<code>`. Every verdict that pushed `nexus` starts with the pull (`git pull` on `nexus`, then `mise exec -- vp i`). Every `aware` or `broke` item gets a concrete action: what to look at, what to decide, or the command to run. For `broke`, the first action is the decision that unblocks the next run.
- `steps`: always these five, in order: `Upstream → thin`, `thin → nexus`, `Type-check`, `Tests`, `Push`. Each `state` is `ok`, `aware`, `broke` or `skipped`, with a detail of a few words (commit count, conflict count, "1 pre-existing failure").
- Pre-existing failures (tests that also fail on `thin`) leave `Tests` at `ok` and stay out of `aware`; they go only in `tests`, so a known failure never colours the verdict.
- `aware`: one entry per item that set the verdict, each with its own `state`, a title naming the thing, and a body of one or two sentences: what happened and why it is safe or not. Empty for `ok`.
- `conflicts`, `rewritten` (`{ file, change }`), `tests` (`{ name, note }`, failing tests only, the note names the failing case and says it also fails on `thin`): the evidence, shown collapsed.

Done when every fact the sync prompt's Report section asks for appears somewhere on the card.

## 3. Show it

1. `html_preview` with the filled document as `html` (a path is refused outside full-access threads). Fix anything clipped or overflowing.
2. `html_render` with the same `html`, `title` "Upstream sync", and `height` set to the preview's `contentHeight`.
3. Final reply: the headline alone, one line. The card carries everything else.

If rendering fails, post the same sections as Markdown instead: headline, Do next, steps as a table, Be aware, evidence.
