import type { EnvironmentId, GitGraphCommit } from "@t3tools/contracts";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { useGT } from "gt-react";
import { CheckIcon, CopyIcon } from "lucide-react";
import { Fragment, memo, type ReactNode } from "react";

import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { cn } from "~/lib/utils";
import { formatFullTimestamp } from "~/timestampFormat";

import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { commitDateLabel, type GraphRow } from "./gitGraph.logic";
import { openGitGraphContextMenu } from "./gitGraphContextMenu";
import { ROW_HEIGHT } from "./gitGraphGeometry";
import { GraphCell } from "./GraphCell";
import { RefLabels } from "./RefLabels";

/** The subject with each case-insensitive occurrence of `query` marked. */
function HighlightedSubject(props: { readonly subject: string; readonly query: string | null }) {
  const { subject, query } = props;
  if (!query) return <span className="truncate">{subject}</span>;
  const lower = subject.toLowerCase();
  const needle = query.toLowerCase();
  const parts: ReactNode[] = [];
  let from = 0;
  for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, from)) {
    if (at > from) parts.push(subject.slice(from, at));
    parts.push(
      <mark key={at} className="rounded-xs bg-warning/40 text-foreground">
        {subject.slice(at, at + needle.length)}
      </mark>,
    );
    from = at + needle.length;
  }
  parts.push(subject.slice(from));
  return <span className="truncate">{parts}</span>;
}

export const GitGraphRow = memo(function GitGraphRow(props: {
  readonly environmentId: EnvironmentId;
  readonly commit: GitGraphCommit;
  readonly row: GraphRow;
  readonly graphWidth: number;
  readonly selected: boolean;
  readonly nowMs: number;
  readonly timestampFormat: TimestampFormat;
  readonly mergeState: "expanded" | "collapsed" | null;
  /** The search query when this commit is a hit. */
  readonly highlight: string | null;
  readonly onToggleMerge: (hash: string) => void;
  readonly onSelect: (hash: string) => void;
  readonly onCompare: (hash: string) => void;
  readonly onOpen: (hash: string) => void;
  readonly onPush: (branch: string) => void;
}) {
  const { commit, row, selected } = props;
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  return (
    <div
      role="option"
      aria-selected={selected}
      className={cn(
        "group/row flex cursor-default items-center gap-2 ps-1.5 pe-2 text-xs",
        selected
          ? "bg-accent text-accent-foreground"
          : props.highlight !== null
            ? "bg-warning/10 hover:bg-warning/20"
            : "hover:bg-accent/50",
      )}
      style={{ height: ROW_HEIGHT }}
      onClick={(event) =>
        event.metaKey || event.ctrlKey ? props.onCompare(commit.hash) : props.onSelect(commit.hash)
      }
      onDoubleClick={() => props.onOpen(commit.hash)}
      onContextMenu={(event) =>
        openGitGraphContextMenu(event, commit, null, props.onSelect, props.onPush)
      }
    >
      <GraphCell
        row={row}
        width={props.graphWidth}
        mergeState={props.mergeState}
        onToggleMerge={() => props.onToggleMerge(commit.hash)}
      />
      {/* Shown on hover or selection, so 300 rows of copy buttons don't crowd the list. */}
      <span
        className={cn(
          "flex shrink-0 opacity-0 focus-within:opacity-100 group-hover/row:opacity-100",
          (selected || isCopied) && "opacity-100",
        )}
      >
        <Button
          type="button"
          size="icon-tiny"
          variant="ghost-muted"
          aria-label={gt`Copy commit hash`}
          onClick={(event) => {
            event.stopPropagation();
            copyToClipboard(commit.hash, undefined);
          }}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          {isCopied ? <CheckIcon /> : <CopyIcon />}
        </Button>
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        <RefLabels
          environmentId={props.environmentId}
          commit={commit}
          color={row.color}
          onSelect={props.onSelect}
          onPush={props.onPush}
        />
        <HighlightedSubject subject={commit.subject} query={props.highlight} />
      </span>
      <SharedTooltipTrigger
        render={<span className="w-12 shrink-0 text-right text-muted-foreground tabular-nums" />}
        label={<CommitTimesCard commit={commit} timestampFormat={props.timestampFormat} />}
        side="left"
      >
        {commitDateLabel(commit.authoredAt, props.nowMs)}
      </SharedTooltipTrigger>
    </div>
  );
});

/** Who wrote and who committed a commit, with exact times, for the row's date column. */
function CommitTimesCard(props: {
  readonly commit: GitGraphCommit;
  readonly timestampFormat: TimestampFormat;
}) {
  const { commit, timestampFormat } = props;
  const gt = useGT();
  const people = [
    {
      role: gt`Authored`,
      name: commit.author,
      email: commit.authorEmail,
      at: commit.authoredAt,
    },
    {
      role: gt`Committed`,
      name: commit.committer,
      email: commit.committerEmail,
      at: commit.committedAt,
    },
  ];
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 py-0.5 text-xs">
      {people.map((person) => (
        <Fragment key={person.role}>
          <span className="text-muted-foreground">{person.role}</span>
          <span className="flex flex-col">
            <span>
              {person.name} <span className="text-muted-foreground">{person.email}</span>
            </span>
            <span className="text-muted-foreground tabular-nums">
              {formatFullTimestamp(person.at, timestampFormat)}
            </span>
          </span>
        </Fragment>
      ))}
    </div>
  );
}
