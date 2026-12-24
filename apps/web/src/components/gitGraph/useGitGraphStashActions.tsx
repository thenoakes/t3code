// Fork: popping, applying, moving and dropping stashes from the Git graph, and the dialog that
// offers a way round uncommitted changes in the way.
import type { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import type { GitGraphStash } from "@t3tools/contracts/gitGraph";
import type { ScopedProjectRef } from "@t3tools/contracts/environment";
import { part, plural, T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { gitGraphEnvironment } from "~/state/gitGraph";
import { useAtomCommand } from "~/state/use-atom-command";

import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import type { GitGraphStashAction } from "./gitGraphContextMenu";
import { gitGraphFailureDetail } from "./GitGraphPushDialog";

const CLASH_LIST_LIMIT = 5;

interface Clash {
  readonly stash: GitGraphStash;
  readonly drop: boolean;
  readonly files: ReadonlyArray<string>;
}

export function useGitGraphStashActions(input: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly threadId: ThreadId;
  readonly projectRef: ScopedProjectRef | null;
  /** After the working tree or the stash list changed. */
  readonly onChanged: () => void;
  /** After a stash was popped or dropped. */
  readonly onGone: (hash: string) => void;
}) {
  const { environmentId, cwd } = input;
  const gt = useGT();
  const messages = useMessages();
  const newThread = useNewThreadHandler();
  const runApply = useAtomCommand(gitGraphEnvironment.applyStash, { reportFailure: false });
  const runToWorktree = useAtomCommand(gitGraphEnvironment.stashToWorktree, {
    reportFailure: false,
  });
  const runDrop = useAtomCommand(gitGraphEnvironment.dropStash, { reportFailure: false });
  const runRestore = useAtomCommand(gitGraphEnvironment.restoreStash, { reportFailure: false });
  const runStashChanges = useAtomCommand(gitGraphEnvironment.stashChanges, {
    reportFailure: false,
  });
  const [pendingHash, setPendingHash] = useState<string | null>(null);
  const [clash, setClash] = useState<Clash | null>(null);

  const failureToast = (title: string, result: Parameters<typeof gitGraphFailureDetail>[0]) =>
    toastManager.add({
      type: "error",
      title,
      description: gitGraphFailureDetail(result, messages) ?? undefined,
    });

  const apply = async (stash: GitGraphStash, drop: boolean) => {
    const result = await runApply({ environmentId, input: { cwd, hash: stash.hash, drop } });
    input.onChanged();
    if (result._tag !== "Success") {
      failureToast(drop ? gt`Could not pop the stash` : gt`Could not apply the stash`, result);
      return;
    }
    const { outcome, clashes } = result.value;
    if (outcome === "clash") return setClash({ stash, drop, files: clashes });
    if (outcome === "conflicts") {
      toastManager.add({
        type: "warning",
        title: gt`Applied with conflicts`,
        description: gt`Resolve the conflicts in the marked files; the stash is kept until you drop it.`,
      });
      return;
    }
    if (drop) input.onGone(stash.hash);
    toastManager.add({
      type: "success",
      title: drop ? gt`Popped stash` : gt`Applied stash`,
      description: stash.message,
    });
  };

  const toNewThread = async (stash: GitGraphStash) => {
    if (input.projectRef === null) return;
    const result = await runToWorktree({ environmentId, input: { cwd, hash: stash.hash } });
    if (result._tag !== "Success") {
      failureToast(gt`Could not apply the stash in a new worktree`, result);
      return;
    }
    await newThread(input.projectRef, {
      branch: result.value.branch,
      worktreePath: result.value.worktreePath,
      envMode: "worktree",
    });
  };

  const drop = async (stash: GitGraphStash) => {
    const result = await runDrop({ environmentId, input: { cwd, hash: stash.hash } });
    input.onChanged();
    if (result._tag !== "Success") {
      failureToast(gt`Could not drop the stash`, result);
      return;
    }
    input.onGone(stash.hash);
    const message = result.value.message || stash.message;
    const id = toastManager.add({
      type: "success",
      title: gt`Dropped stash`,
      description: stash.message,
      actionProps: {
        children: gt`Undo`,
        onClick: () => {
          toastManager.close(id);
          void runRestore({ environmentId, input: { cwd, hash: stash.hash, message } }).then(
            (restored) => {
              input.onChanged();
              if (restored._tag !== "Success")
                failureToast(gt`Could not restore the stash`, restored);
            },
          );
        },
      },
    });
  };

  const pending = async (stash: GitGraphStash, work: () => Promise<void>) => {
    if (pendingHash !== null) return;
    setPendingHash(stash.hash);
    try {
      await work();
    } finally {
      setPendingHash(null);
    }
  };

  const run = (action: GitGraphStashAction, stash: GitGraphStash) =>
    void pending(stash, () => {
      switch (action) {
        case "pop":
          return apply(stash, true);
        case "apply":
          return apply(stash, false);
        case "apply-new-thread":
          return toNewThread(stash);
        case "drop":
          return drop(stash);
      }
    });

  // The uncommitted changes go into a stash of their own first, so the tree is clean.
  const stashFirst = (current: Clash) => {
    setClash(null);
    void pending(current.stash, async () => {
      const stashed = await runStashChanges({
        environmentId,
        input: { cwd, threadId: input.threadId },
      });
      if (stashed._tag !== "Success") {
        input.onChanged();
        failureToast(gt`Could not stash the uncommitted changes`, stashed);
        return;
      }
      await apply(current.stash, current.drop);
    });
  };

  const shown = clash?.files.slice(0, CLASH_LIST_LIMIT) ?? [];
  const more = (clash?.files.length ?? 0) - shown.length;
  const dialog = (
    <AlertDialog open={clash !== null} onOpenChange={(open) => (open ? undefined : setClash(null))}>
      <AlertDialogPopup>
        {clash === null ? null : (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {clash.drop
                  ? gt`Pop the stash over your changes?`
                  : gt`Apply the stash over your changes?`}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {gt`${plural(
                  { count: clash.files.length },
                  {
                    one: part`Uncommitted changes touch ${{ count: clash.files.length }} file the stash also changes. Nothing was applied.`,
                    other: part`Uncommitted changes touch ${{ count: clash.files.length }} files the stash also changes. Nothing was applied.`,
                  },
                )}`}
              </AlertDialogDescription>
              <ul className="mt-1 flex flex-col gap-0.5 font-mono text-muted-foreground text-xs">
                {shown.map((file) => (
                  <li key={file} className="truncate">
                    {file}
                  </li>
                ))}
                {more > 0 ? <li>{gt`and ${{ count: more }} more`}</li> : null}
              </ul>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogClose render={<Button variant="outline" />}>
                <T>Cancel</T>
              </AlertDialogClose>
              <Button
                variant="outline"
                onClick={() => {
                  setClash(null);
                  run("apply-new-thread", clash.stash);
                }}
              >
                <T>Apply in a new thread</T>
              </Button>
              <Button onClick={() => stashFirst(clash)}>
                {clash.drop ? <T>Stash mine, then pop</T> : <T>Stash mine, then apply</T>}
              </Button>
            </AlertDialogFooter>
          </>
        )}
      </AlertDialogPopup>
    </AlertDialog>
  );

  return { pendingHash, run, dialog };
}
