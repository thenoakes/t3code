// Fork: a stash as a row hanging off the commit it was made on.
import type { GitGraphStash } from "@t3tools/contracts/gitGraph";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { useGT } from "gt-react";
import { ArchiveIcon } from "lucide-react";
import { memo } from "react";

import { contextMenuSourceOf } from "~/contextMenuSource";
import { cn } from "~/lib/utils";
import { formatFullTimestamp } from "~/timestampFormat";

import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { commitDateLabel, type GraphRow } from "./gitGraph.logic";
import { type GitGraphStashAction, showGitGraphStashMenu } from "./gitGraphContextMenu";
import { ROW_HEIGHT } from "./gitGraphGeometry";
import { GraphCell } from "./GraphCell";

export const GitGraphStashRow = memo(function GitGraphStashRow(props: {
  readonly stash: GitGraphStash;
  readonly row: GraphRow;
  readonly graphWidth: number;
  readonly selected: boolean;
  readonly pending: boolean;
  readonly canWrite: boolean;
  readonly nowMs: number;
  readonly timestampFormat: TimestampFormat;
  readonly onSelect: (hash: string) => void;
  readonly onAction: (action: GitGraphStashAction, stash: GitGraphStash) => void;
}) {
  const { stash } = props;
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
      onClick={() => props.onSelect(stash.hash)}
      onDoubleClick={() => {
        if (props.canWrite && !props.pending) props.onAction("pop", stash);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        props.onSelect(stash.hash);
        if (props.pending) return;
        void showGitGraphStashMenu({
          hash: stash.hash,
          canWrite: props.canWrite,
          position: { x: event.clientX, y: event.clientY },
          source: contextMenuSourceOf(event),
          onAction: (action) => props.onAction(action, stash),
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
      <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground">
        {props.pending ? (
          <Spinner size="xs" tone="muted" />
        ) : (
          <ArchiveIcon aria-hidden className="size-3" />
        )}
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className="shrink-0 rounded border border-border/70 px-1 py-px text-3xs text-muted-foreground leading-tight">
          {stash.branch === null
            ? gt`Stash`
            : gt({ context: "a stash made on a branch" })`Stash on ${{ branch: stash.branch }}`}
        </span>
        <span className="truncate text-muted-foreground italic">{stash.message}</span>
      </span>
      <SharedTooltipTrigger
        render={<span className="w-12 shrink-0 text-right text-muted-foreground tabular-nums" />}
        label={gt`Stashed ${{ at: formatFullTimestamp(stash.createdAt, props.timestampFormat) }}`}
        side="left"
      >
        {commitDateLabel(stash.createdAt, props.nowMs)}
      </SharedTooltipTrigger>
    </div>
  );
});
