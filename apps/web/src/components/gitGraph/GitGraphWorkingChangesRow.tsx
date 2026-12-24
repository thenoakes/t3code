// Fork: the uncommitted-changes row above the checked-out commit, and its staged and unstaged counts.
import type { GitGraphWorkingChanges } from "@t3tools/contracts/gitGraph";
import type { VcsStatusResult } from "@t3tools/contracts/git";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useGT } from "gt-react";
import { CircleCheckIcon, CircleDashedIcon } from "lucide-react";
import { memo } from "react";

import { contextMenuSourceOf } from "~/contextMenuSource";
import { cn } from "~/lib/utils";

import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { WORKING_CHANGES_HASH, type GraphRow } from "./gitGraph.logic";
import { showGitGraphWorkingChangesMenu } from "./gitGraphContextMenu";
import { ROW_HEIGHT } from "./gitGraphGeometry";
import { GraphCell } from "./GraphCell";

export type WorkingChangesAction = "commit-staged" | "commit-all" | "stash";

export const workingChangeCount = (changes: GitGraphWorkingChanges) =>
  changes.staged + changes.unstaged + changes.untracked;

export const workingChangesKey = (changes: GitGraphWorkingChanges | null) =>
  changes === null ? "" : `${changes.staged}:${changes.unstaged}:${changes.untracked}`;

export function workingTreeStatusKey(
  result: AsyncResult.AsyncResult<VcsStatusResult, unknown>,
): string | null {
  const status = AsyncResult.getOrElse(result, () => null);
  if (status === null) return null;
  const tree = status.workingTree;
  return `${status.refName}|${tree.filesDigest ?? ""}|${tree.fileCount ?? tree.files.length}|${tree.insertions}|${tree.deletions}`;
}

/** Uncommitted changes as a row above the checked-out commit, with staged and unstaged counts. */
export const GitGraphWorkingChangesRow = memo(function GitGraphWorkingChangesRow(props: {
  readonly changes: GitGraphWorkingChanges;
  readonly row: GraphRow;
  readonly graphWidth: number;
  readonly selected: boolean;
  readonly pending: WorkingChangesAction | null;
  readonly canWrite: boolean;
  readonly onSelect: (hash: string) => void;
  readonly onOpen: (hash: string) => void;
  readonly onAction: (action: WorkingChangesAction) => void;
}) {
  const { changes, pending } = props;
  const gt = useGT();
  return (
    <div
      role="option"
      aria-selected={props.selected}
      className={cn(
        "group/row flex cursor-default items-center gap-2 ps-1.5 pe-2 text-xs",
        props.selected ? "bg-accent text-accent-foreground" : "hover:bg-accent/50",
      )}
      style={{ height: ROW_HEIGHT }}
      onClick={() => props.onSelect(WORKING_CHANGES_HASH)}
      onDoubleClick={() => props.onOpen(WORKING_CHANGES_HASH)}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        props.onSelect(WORKING_CHANGES_HASH);
        if (!props.canWrite || pending !== null) return;
        void showGitGraphWorkingChangesMenu({
          changes,
          position: { x: event.clientX, y: event.clientY },
          source: contextMenuSourceOf(event),
          onAction: props.onAction,
        });
      }}
    >
      <GraphCell
        row={props.row}
        width={props.graphWidth}
        mergeState={null}
        uncommitted
        onToggleMerge={() => {}}
      />
      {/* Holds the copy button's place, so the label lines up with commit subjects. */}
      <span aria-hidden className="size-4 shrink-0" />
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className="truncate text-muted-foreground italic">
          {pending === "stash"
            ? gt`Stashing…`
            : pending !== null
              ? gt`Committing…`
              : gt`Uncommitted changes`}
        </span>
        {pending !== null ? <Spinner size="xs" tone="muted" /> : null}
        <WorkingChangesChips changes={changes} />
      </span>
    </div>
  );
});

/** Staged and unstaged file counts, as chips. */
export function WorkingChangesChips(props: { readonly changes: GitGraphWorkingChanges }) {
  const { changes } = props;
  const gt = useGT();
  const unstaged = changes.unstaged + changes.untracked;
  return (
    <>
      {changes.staged > 0 ? (
        <SharedTooltipTrigger
          render={
            <span className="flex shrink-0 items-center gap-1 rounded border border-success/40 bg-success/10 px-1 py-px text-3xs text-foreground leading-tight tabular-nums" />
          }
          label={gt`Files staged for the next commit`}
        >
          <CircleCheckIcon aria-hidden className="size-2.5 text-success" />
          {gt`${{ count: changes.staged }} staged`}
        </SharedTooltipTrigger>
      ) : null}
      {unstaged > 0 ? (
        <SharedTooltipTrigger
          render={
            <span className="flex shrink-0 items-center gap-1 rounded border border-warning/40 bg-warning/10 px-1 py-px text-3xs text-foreground leading-tight tabular-nums" />
          }
          label={
            changes.untracked > 0
              ? gt`${{ changed: changes.unstaged }} changed and ${{ untracked: changes.untracked }} untracked files not staged`
              : gt`Changed files not staged`
          }
        >
          <CircleDashedIcon aria-hidden className="size-2.5 text-warning" />
          {gt`${{ count: unstaged }} unstaged`}
        </SharedTooltipTrigger>
      ) : null}
    </>
  );
}
