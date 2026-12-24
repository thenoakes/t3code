import type { ContextMenuItem, ContextMenuSource } from "@t3tools/contracts/ipc";
import type { GitGraphCommit, GitGraphWorkingChanges } from "@t3tools/contracts/gitGraph";
import { type M, getMessages, msg } from "gt-react";
import type { MouseEvent } from "react";

import { contextMenuSourceOf } from "~/contextMenuSource";
import { namedClipboardTarget, writeTextToClipboard } from "~/hooks/useCopyToClipboard";
import { readLocalApi } from "~/localApi";

import { toastManager } from "../ui/toast";
import { refLabels, type RefLabel } from "./gitGraph.logic";

/** What a commit's menu asks the panel to do; copying SHAs and names it does itself. */
export type GitGraphCommitAction =
  | { readonly kind: "push"; readonly branch: string }
  | { readonly kind: "new-thread"; readonly base: string }
  | { readonly kind: "create-ref"; readonly refKind: "branch" | "tag"; readonly hash: string }
  | { readonly kind: "copy-message"; readonly hash: string }
  | { readonly kind: "reset"; readonly hash: string }
  | { readonly kind: "rename-branch"; readonly name: string }
  | { readonly kind: "delete-ref"; readonly refKind: "branch" | "tag"; readonly name: string };

export interface GitGraphCommitMenu {
  readonly canWrite: boolean;
  readonly onAction: (action: GitGraphCommitAction) => void;
}

const SHORT_SHA_LENGTH = 7;

function gitGraphContextMenuItems(
  m: M,
  commit: GitGraphCommit,
  ref: RefLabel | null,
  canWrite: boolean,
): ContextMenuItem[] {
  // A detached HEAD label names no branch, so there is nothing to copy for it.
  const named = ref ? [ref] : refLabels(commit.refs).filter((label) => label.name !== "HEAD");
  const pushable = ref !== null && (ref.kind === "head" || ref.kind === "branch");
  const checkedOut = commit.refs.some((candidate) => candidate.kind === "head");
  // Git refuses to delete a branch some worktree has checked out.
  const deletable =
    ref !== null && (ref.kind === "tag" || (ref.kind === "branch" && ref.worktreePath === null));
  const refItems: ContextMenuItem[] = [
    ...(pushable ? [{ id: "push", label: m(msg("Push…")), icon: "cloud-upload" }] : []),
    ...(canWrite && pushable
      ? [{ id: "rename-branch", label: m(msg("Rename branch…")), icon: "pencil" }]
      : []),
    ...(canWrite && deletable
      ? [
          {
            id: "delete-ref",
            label: ref.kind === "tag" ? m(msg("Delete tag")) : m(msg("Delete branch")),
            icon: "trash",
            destructive: true,
          },
        ]
      : []),
  ];
  return [
    ...refItems,
    {
      id: "new-thread",
      label: m(msg("New thread from here")),
      icon: "message-square-plus",
      separatorBefore: refItems.length > 0,
    },
    ...(canWrite
      ? [
          { id: "create-branch", label: m(msg("Create branch here…")), icon: "git-branch" },
          { id: "create-tag", label: m(msg("Create tag here…")), icon: "hash" },
          ...(checkedOut
            ? []
            : [
                {
                  id: "reset",
                  label: m(msg("Reset current branch to here…")),
                  icon: "undo-2",
                  separatorBefore: true,
                },
              ]),
        ]
      : []),
    {
      id: "copy",
      label: m(msg("Copy")),
      icon: "copy",
      separatorBefore: true,
      children: [
        { id: "sha", label: m(msg("Commit SHA")) },
        {
          id: "short-sha",
          label: m(msg("Short SHA")),
          detail: commit.hash.slice(0, SHORT_SHA_LENGTH),
        },
        { id: "message", label: m(msg("Commit message")) },
        ...named.map((label, index) => ({
          id: `ref:${label.name}`,
          label: label.name,
          separatorBefore: index === 0,
        })),
      ],
    },
  ];
}

/**
 * Starts work from a commit or copies what names it; `ref` is the chip right-clicked, whose branch
 * a new thread starts from and which a local branch's chip also offers to push.
 */
export async function showGitGraphContextMenu(input: {
  readonly commit: GitGraphCommit;
  readonly ref: RefLabel | null;
  readonly position: { readonly x: number; readonly y: number };
  readonly source: ContextMenuSource;
  readonly menu: GitGraphCommitMenu;
}): Promise<void> {
  const m = await getMessages();
  const api = readLocalApi();
  if (!api) return;
  const { commit, ref, menu } = input;
  let action: string | null;
  try {
    action = await api.contextMenu.show(
      gitGraphContextMenuItems(m, commit, ref, menu.canWrite),
      input.position,
      input.source,
    );
  } catch {
    return;
  }
  switch (action) {
    case null:
      return;
    case "push":
      if (ref) menu.onAction({ kind: "push", branch: ref.name });
      return;
    case "new-thread":
      // A branch chip starts the thread from the branch; a row, from the commit itself.
      menu.onAction({
        kind: "new-thread",
        base: ref && ref.kind !== "tag" ? ref.name : commit.hash,
      });
      return;
    case "create-branch":
    case "create-tag":
      menu.onAction({
        kind: "create-ref",
        refKind: action === "create-branch" ? "branch" : "tag",
        hash: commit.hash,
      });
      return;
    case "message":
      menu.onAction({ kind: "copy-message", hash: commit.hash });
      return;
    case "reset":
      menu.onAction({ kind: "reset", hash: commit.hash });
      return;
    case "rename-branch":
      if (ref) menu.onAction({ kind: "rename-branch", name: ref.name });
      return;
    case "delete-ref":
      if (ref) {
        menu.onAction({
          kind: "delete-ref",
          refKind: ref.kind === "tag" ? "tag" : "branch",
          name: ref.name,
        });
      }
      return;
  }
  const copied =
    action === "sha"
      ? { text: commit.hash, target: "commit SHA" }
      : action === "short-sha"
        ? { text: commit.hash.slice(0, SHORT_SHA_LENGTH), target: "short SHA" }
        : action.startsWith("ref:")
          ? { text: action.slice("ref:".length), target: "ref name" }
          : null;
  if (copied) await copyText(m, copied.text, copied.target);
}

export async function copyText(m: M, text: string, target: string): Promise<void> {
  try {
    await writeTextToClipboard(text, namedClipboardTarget(target));
  } catch {
    toastManager.add({ type: "error", title: m(msg("Could not copy to the clipboard")) });
  }
}

type WorkingChangesAction = "commit-staged" | "commit-all" | "stash";

function workingChangesMenuItems(m: M, changes: GitGraphWorkingChanges): ContextMenuItem[] {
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
  const m = await getMessages();
  const api = readLocalApi();
  if (!api) return;
  let action: string | null;
  try {
    action = await api.contextMenu.show(
      workingChangesMenuItems(m, input.changes),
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

/** Opens the commit menu from a right-click on its row or one of its labels, selecting it. */
export function openGitGraphContextMenu(
  event: MouseEvent,
  commit: GitGraphCommit,
  ref: RefLabel | null,
  onSelect: (hash: string) => void,
  menu: GitGraphCommitMenu,
) {
  event.preventDefault();
  event.stopPropagation();
  onSelect(commit.hash);
  void showGitGraphContextMenu({
    commit,
    ref,
    position: { x: event.clientX, y: event.clientY },
    source: contextMenuSourceOf(event),
    menu,
  });
}

export type GitGraphStashAction = "pop" | "apply" | "apply-new-thread" | "drop";

function stashMenuItems(m: M, canWrite: boolean): ContextMenuItem[] {
  const copy = { id: "copy-sha", label: m(msg("Copy stash SHA")), icon: "copy" };
  if (!canWrite) return [copy];
  return [
    { id: "pop", label: m(msg("Pop stash")), icon: "archive-restore" },
    { id: "apply", label: m(msg("Apply stash")), icon: "check" },
    { id: "apply-new-thread", label: m(msg("Apply in a new thread")), icon: "message-square-plus" },
    { id: "drop", label: m(msg("Drop stash")), icon: "trash", destructive: true },
    { ...copy, separatorBefore: true },
  ];
}

/** Restores a stash here or in a new thread, or drops it. */
export async function showGitGraphStashMenu(input: {
  readonly hash: string;
  readonly canWrite: boolean;
  readonly position: { readonly x: number; readonly y: number };
  readonly source: ContextMenuSource;
  readonly onAction: (action: GitGraphStashAction) => void;
}): Promise<void> {
  const m = await getMessages();
  const api = readLocalApi();
  if (!api) return;
  let action: string | null;
  try {
    action = await api.contextMenu.show(
      stashMenuItems(m, input.canWrite),
      input.position,
      input.source,
    );
  } catch {
    return;
  }
  if (action === "copy-sha") return copyText(m, input.hash, "stash SHA");
  if (
    action === "pop" ||
    action === "apply" ||
    action === "apply-new-thread" ||
    action === "drop"
  ) {
    input.onAction(action);
  }
}
