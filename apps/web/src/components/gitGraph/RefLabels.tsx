// Fork: a commit's branch and tag labels in the Git graph, with what each stands for on hover.
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { GitGraphCommit } from "@t3tools/contracts/gitGraph";
import { normalizeProjectPathForComparison } from "@t3tools/shared/path";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { CloudIcon, FolderGit2Icon, LaptopIcon, TagIcon } from "lucide-react";

import { useArchivedThreadSnapshots } from "~/lib/archivedThreadsState";
import { cn } from "~/lib/utils";
import { useQuietThreadShells } from "~/state/entities";
import { buildThreadRouteParams } from "~/threadRoutes";
import { formatWorktreePathForDisplay } from "~/worktreeCleanup";

import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { refLabels, type RefLabel } from "./gitGraph.logic";
import { type GitGraphCommitMenu, openGitGraphContextMenu } from "./gitGraphContextMenu";
import { laneColor } from "./gitGraphGeometry";

// Labels take their commit's lane colour; icons say what kind of ref each is.
export function RefLabels(props: {
  readonly environmentId: EnvironmentId;
  readonly commit: GitGraphCommit;
  readonly color: number;
  readonly onSelect: (hash: string) => void;
  readonly menu: GitGraphCommitMenu;
}) {
  const gt = useGT();
  if (props.commit.refs.length === 0) return null;
  const color = laneColor(props.color);
  return refLabels(props.commit.refs).map((label) => {
    const local = label.kind === "head" || label.kind === "branch";
    const detached = label.kind === "head" && label.name === "HEAD";
    return (
      <SharedTooltipTrigger
        key={`${label.kind}:${label.name}`}
        render={
          <span
            className="flex max-w-40 shrink-0 items-center gap-1 rounded border px-1 py-px text-3xs text-foreground leading-tight"
            style={{
              borderColor: `color-mix(in srgb, ${color} 55%, transparent)`,
              backgroundColor: `color-mix(in srgb, ${color} 15%, transparent)`,
            }}
            onContextMenu={(event) =>
              openGitGraphContextMenu(
                event,
                props.commit,
                detached ? null : label,
                props.onSelect,
                props.menu,
              )
            }
          />
        }
        label={<RefLabelCard environmentId={props.environmentId} label={label} color={color} />}
        side="bottom"
        align="start"
      >
        {label.kind === "head" && !detached ? (
          <span
            role="img"
            aria-label={gt`Checked out`}
            className="size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: color }}
          />
        ) : null}
        {label.worktreePath !== null ? (
          <span
            role="img"
            aria-label={gt`Checked out in another worktree`}
            className="size-1.5 shrink-0 rounded-full border"
            style={{ borderColor: color }}
          />
        ) : null}
        <span className={cn("truncate", label.kind === "head" && "font-semibold")}>
          {label.name}
        </span>
        {local && !detached ? (
          <LaptopIcon aria-label={gt`Local branch`} className="size-2.5 shrink-0" />
        ) : null}
        {label.kind === "remote" || label.remotes.length > 0 ? (
          <CloudIcon aria-label={gt`Remote branch`} className="size-2.5 shrink-0" />
        ) : null}
        {label.kind === "tag" ? (
          <TagIcon aria-label={gt`Tag`} className="size-2.5 shrink-0" />
        ) : null}
      </SharedTooltipTrigger>
    );
  });
}

/** What a ref label stands for, in full: its kind and the remote branches on the same commit. */
function RefLabelCard(props: {
  readonly environmentId: EnvironmentId;
  readonly label: RefLabel;
  readonly color: string;
}) {
  const { label, color } = props;
  const gt = useGT();
  const detached = label.kind === "head" && label.name === "HEAD";
  return (
    <div className="flex min-w-40 flex-col gap-1 py-0.5 text-xs">
      <span className="break-all font-medium">{detached ? gt`Detached HEAD` : label.name}</span>
      {label.kind === "head" && !detached ? (
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
          {gt`Checked out`}
        </span>
      ) : null}
      {(label.kind === "head" && !detached) || label.kind === "branch" ? (
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <LaptopIcon aria-hidden className="size-3 shrink-0" />
          {gt`Local branch`}
        </span>
      ) : null}
      {label.kind === "remote" ? (
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <CloudIcon aria-hidden className="size-3 shrink-0" />
          {gt`Remote branch`}
        </span>
      ) : null}
      {label.remotes.map((remote) => (
        <span key={remote} className="flex items-center gap-1.5 text-muted-foreground">
          <CloudIcon aria-hidden className="size-3 shrink-0" />
          <span className="break-all">
            {gt`In sync with ${{ remoteBranch: `${remote}/${label.name}` }}`}
          </span>
        </span>
      ))}
      {label.kind === "tag" ? (
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <TagIcon aria-hidden className="size-3 shrink-0" />
          {gt`Tag`}
        </span>
      ) : null}
      {label.worktreePath !== null ? (
        <WorktreeDetails
          environmentId={props.environmentId}
          worktreePath={label.worktreePath}
          color={color}
        />
      ) : null}
    </div>
  );
}

const WORKTREE_THREAD_LIMIT = 5;

/** Where a branch is checked out, and the threads working there; mounted only while hovered. */
function WorktreeDetails(props: {
  readonly environmentId: EnvironmentId;
  readonly worktreePath: string;
  readonly color: string;
}) {
  const { environmentId, worktreePath, color } = props;
  const gt = useGT();
  const key = normalizeProjectPathForComparison(worktreePath);
  const inWorktree = (thread: {
    readonly environmentId?: EnvironmentId;
    readonly worktreePath: string | null;
  }) =>
    thread.worktreePath !== null && normalizeProjectPathForComparison(thread.worktreePath) === key;
  const open = useQuietThreadShells().filter(
    (thread) =>
      thread.environmentId === environmentId && thread.archivedAt === null && inWorktree(thread),
  );
  const archived = useArchivedThreadSnapshots([environmentId]);
  const archivedThreads = (
    archived.snapshots.find((entry) => entry.environmentId === environmentId)?.snapshot.threads ??
    []
  ).filter(inWorktree);
  const threads = [
    ...open.map((thread) => ({ id: thread.id, title: thread.title, archived: false })),
    ...archivedThreads.map((thread) => ({ id: thread.id, title: thread.title, archived: true })),
  ];
  return (
    <>
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <span className="size-2 shrink-0 rounded-full border" style={{ borderColor: color }} />
        {gt`Checked out in another worktree`}
      </span>
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <FolderGit2Icon aria-hidden className="size-3 shrink-0" />
        <span className="break-all">{formatWorktreePathForDisplay(worktreePath)}</span>
      </span>
      {threads.length > 0 ? (
        <ul className="flex flex-col gap-0.5 border-t pt-1">
          {threads.slice(0, WORKTREE_THREAD_LIMIT).map((thread) => (
            <li key={thread.id} className="flex min-w-0 items-center gap-1.5">
              <Link
                to="/$environmentId/$threadId"
                params={buildThreadRouteParams({ environmentId, threadId: thread.id })}
                className="min-w-0 truncate underline-offset-2 hover:underline"
              >
                {thread.title}
              </Link>
              {thread.archived ? (
                <span className="shrink-0 text-muted-foreground">{gt`Archived`}</span>
              ) : null}
            </li>
          ))}
          {threads.length > WORKTREE_THREAD_LIMIT ? (
            <li className="text-muted-foreground">
              {gt`${{ count: threads.length - WORKTREE_THREAD_LIMIT }} more`}
            </li>
          ) : null}
        </ul>
      ) : archived.isLoading ? null : (
        <span className="border-t pt-1 text-muted-foreground">{gt`No threads use this worktree`}</span>
      )}
    </>
  );
}
