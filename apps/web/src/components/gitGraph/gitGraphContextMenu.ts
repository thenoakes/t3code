import type {
  ContextMenuItem,
  ContextMenuSource,
  GitGraphCommit,
  GitGraphWorkingChanges,
} from "@t3tools/contracts";
import { msg } from "gt-react";

import { namedClipboardTarget, writeTextToClipboard } from "~/hooks/useCopyToClipboard";
import { m } from "~/i18n/messages";
import { readLocalApi } from "~/localApi";

import { toastManager } from "../ui/toast";
import { refLabels, type RefLabel } from "./gitGraph.logic";

const copyNameLabel = (labels: ReadonlyArray<RefLabel>) =>
  labels.every((label) => label.kind === "tag")
    ? m(msg("Copy tag name"))
    : labels.every((label) => label.kind !== "tag")
      ? m(msg("Copy branch name"))
      : m(msg("Copy branch or tag name"));

function gitGraphContextMenuItems(commit: GitGraphCommit, ref: RefLabel | null): ContextMenuItem[] {
  const sha: ContextMenuItem = { id: "sha", label: m(msg("Copy commit SHA")), icon: "copy" };
  if (ref) {
    const copy = [{ id: `ref:${ref.name}`, label: copyNameLabel([ref]), icon: "copy" }, sha];
    if (ref.kind !== "head" && ref.kind !== "branch") return copy;
    return [{ id: "push", label: m(msg("Push…")), icon: "cloud-upload" }, ...copy];
  }
  // A detached HEAD label names no branch, so there is nothing to copy for it.
  const named = refLabels(commit.refs).filter((label) => label.name !== "HEAD");
  const only = named.length === 1 ? named[0] : undefined;
  if (only) return [sha, { id: `ref:${only.name}`, label: copyNameLabel(named), icon: "copy" }];
  if (named.length === 0) return [sha];
  return [
    sha,
    {
      id: "names",
      label: copyNameLabel(named),
      icon: "copy",
      children: named.map((label) => ({ id: `ref:${label.name}`, label: label.name })),
    },
  ];
}

/**
 * Copies a commit's SHA, or one of its branch or tag names; `ref` is the chip right-clicked, and a
 * local branch's chip also offers to push it.
 */
export async function showGitGraphContextMenu(input: {
  readonly commit: GitGraphCommit;
  readonly ref: RefLabel | null;
  readonly position: { readonly x: number; readonly y: number };
  readonly source: ContextMenuSource;
  readonly onPush: (branch: string) => void;
}): Promise<void> {
  const api = readLocalApi();
  if (!api) return;
  let action: string | null;
  try {
    action = await api.contextMenu.show(
      gitGraphContextMenuItems(input.commit, input.ref),
      input.position,
      input.source,
    );
  } catch {
    return;
  }
  if (action === null) return;
  if (action === "push" && input.ref) return input.onPush(input.ref.name);
  const isSha = action === "sha";
  if (!isSha && !action.startsWith("ref:")) return;
  try {
    await writeTextToClipboard(
      isSha ? input.commit.hash : action.slice("ref:".length),
      namedClipboardTarget(isSha ? "commit SHA" : "ref name"),
    );
  } catch {
    toastManager.add({ type: "error", title: m(msg("Could not copy to the clipboard")) });
  }
}

type WorkingChangesAction = "commit-staged" | "commit-all" | "stash";

function workingChangesMenuItems(changes: GitGraphWorkingChanges): ContextMenuItem[] {
  const unstaged = changes.unstaged + changes.untracked > 0;
  return [
    ...(changes.staged > 0
      ? [{ id: "commit-staged", label: m(msg("Commit staged changes")), icon: "circle-check" }]
      : []),
    ...(unstaged
      ? [
          {
            id: "commit-all",
            label: changes.staged > 0 ? m(msg("Commit all changes")) : m(msg("Commit changes")),
            icon: "circle-check",
          },
        ]
      : []),
    { id: "stash", label: m(msg("Stash changes")), icon: "archive" },
  ];
}

/** Commits or stashes the uncommitted changes; the model writes the message for either. */
export async function showGitGraphWorkingChangesMenu(input: {
  readonly changes: GitGraphWorkingChanges;
  readonly position: { readonly x: number; readonly y: number };
  readonly source: ContextMenuSource;
  readonly onAction: (action: WorkingChangesAction) => void;
}): Promise<void> {
  const api = readLocalApi();
  if (!api) return;
  let action: string | null;
  try {
    action = await api.contextMenu.show(
      workingChangesMenuItems(input.changes),
      input.position,
      input.source,
    );
  } catch {
    return;
  }
  if (action === "commit-staged" || action === "commit-all" || action === "stash") {
    input.onAction(action);
  }
}
