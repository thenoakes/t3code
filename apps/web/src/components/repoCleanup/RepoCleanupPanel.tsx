// Fork: the Cleanup tab. It lays out the facts about a repository's worktrees and local branches
// (what each holds that exists nowhere else, what uses it, how much disk it takes) so the user
// can decide what to remove, one item at a time.
import { AuthSourceControlWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  RepoCleanupBranch,
  RepoCleanupPullRequest,
  RepoCleanupThread,
  RepoCleanupWorktree,
} from "@t3tools/contracts/repoCleanup";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useAtomValue } from "@effect/atom-react";
import { sourceControlClients } from "@t3tools/client-runtime/source-control-clients";
import type { PullRequestListEntry } from "@t3tools/contracts/pullRequest";
import { Link } from "@tanstack/react-router";
import { mSource, T, useGT } from "gt-react";
import {
  CloudDownloadIcon,
  EllipsisIcon,
  FolderGit2Icon,
  GitBranchIcon,
  RotateCwIcon,
  Trash2Icon,
} from "lucide-react";
import { useState, type ReactElement, type ReactNode } from "react";

import { requestConfirmDialog } from "~/confirmDialog";
import { formatBytes } from "~/lib/formatBytes";
import { cn } from "~/lib/utils";
import { useThreadShell } from "~/state/entities";
import { gitGraphEnvironment } from "~/state/gitGraph";
import { pullRequestEnvironment } from "~/state/pullRequests";
import { useEnvironmentQuery } from "~/state/query";
import { repoCleanupEnvironment } from "~/state/repoCleanup";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { vcsEnvironment } from "~/state/vcs";
import { useNowMinute } from "~/hooks/useNowMinute";
import { buildThreadRouteParams } from "~/threadRoutes";
import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import { formatWorktreePathForDisplay } from "~/worktreeCleanup";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { PullRequestGlyph } from "../pullRequest/pullRequestIcons";
import { usePullRequestActionRunner } from "../pullRequest/usePullRequestActions";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import {
  STALE_PULL_REQUEST_DAYS,
  branchWorkAtRisk,
  daysSince,
  sortPullRequestsByActivity,
  holdsNothingAtRisk,
  sortWorktrees,
  visibleBranches,
  worktreeWorkAtRisk,
  type BranchFilter,
  type WorkAtRisk,
} from "./repoCleanup.logic";

type Section = "worktrees" | "branches" | "pull-requests";

const confirm = async (message: string) =>
  (await requestConfirmDialog(message, { variant: "destructive" })) ?? window.confirm(message);

export function RepoCleanupPanel(props: {
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
  readonly cwd: string;
}) {
  const { environmentId, threadRef, cwd } = props;
  const gt = useGT();
  const projectId = useThreadShell(threadRef)?.projectId ?? null;
  const scan = useEnvironmentQuery(
    projectId === null
      ? null
      : repoCleanupEnvironment.scan({ environmentId, input: { cwd, projectId } }),
  );
  const [section, setSection] = useState<Section>("worktrees");
  const pullRequests = useEnvironmentQuery(
    projectId === null
      ? null
      : pullRequestEnvironment.list({
          environmentId,
          input: { state: "open", involvement: "authored", projectId, limit: 100 },
        }),
  );
  const [branchFilter, setBranchFilter] = useState<BranchFilter>("all");
  const [fetching, setFetching] = useState(false);
  const canWrite = useEnvironmentScope(environmentId, AuthSourceControlWriteScope);
  const runFetch = useAtomCommand(gitGraphEnvironment.fetch, { reportFailure: false });
  const removeWorktree = useAtomCommand(vcsEnvironment.removeWorktree, { reportFailure: false });
  const deleteBranch = useAtomCommand(repoCleanupEnvironment.deleteBranch, {
    reportFailure: false,
  });

  const data = scan.data;
  const fetchRemotes = async () => {
    setFetching(true);
    const result = await runFetch({ environmentId, input: { cwd } });
    setFetching(false);
    if (result._tag !== "Success") {
      toastManager.add({ type: "error", title: gt`Fetch failed` });
    }
    scan.refresh();
  };

  const onRemoveWorktree = async (worktree: RepoCleanupWorktree, withBranch: boolean) => {
    const name = formatWorktreePathForDisplay(worktree.path);
    const lines = [
      withBranch
        ? gt`Remove ${{ name }} and delete branch ${{ branch: worktree.branch ?? "" }}?`
        : gt`Remove ${{ name }}?`,
      ...riskLines(worktreeWorkAtRisk(worktree), gt),
      ...threadLines(worktree.threads, gt),
    ];
    if (!(await confirm(lines.join("\n")))) return;
    const removed = await removeWorktree({
      environmentId,
      input: { cwd, path: worktree.path, force: true },
    });
    if (removed._tag !== "Success") {
      toastManager.add({ type: "error", title: gt`Could not remove ${{ name }}` });
      scan.refresh();
      return;
    }
    if (withBranch && worktree.branch !== null) {
      const deleted = await deleteBranch({
        environmentId,
        input: { cwd, branch: worktree.branch, force: true },
      });
      if (deleted._tag !== "Success") {
        toastManager.add({
          type: "error",
          title: gt`Removed ${{ name }}, but could not delete its branch`,
        });
      }
    }
    toastManager.add({ type: "success", title: gt`Removed ${{ name }}` });
    scan.refresh();
  };

  const onDeleteBranch = async (branch: RepoCleanupBranch) => {
    const lines = [
      gt`Delete branch ${{ branch: branch.name }}?`,
      ...riskLines(branchWorkAtRisk(branch), gt),
      ...(branch.upstream !== null && !branch.upstreamGone
        ? [gt`Its remote branch ${{ upstream: branch.upstream }} stays.`]
        : []),
      ...threadLines(branch.threads, gt),
    ];
    if (!(await confirm(lines.join("\n")))) return;
    const deleted = await deleteBranch({
      environmentId,
      input: { cwd, branch: branch.name, force: true },
    });
    toastManager.add(
      deleted._tag === "Success"
        ? { type: "success", title: gt`Deleted ${{ branch: branch.name }}` }
        : { type: "error", title: gt`Could not delete ${{ branch: branch.name }}` },
    );
    scan.refresh();
  };

  const scanPending =
    data !== null ? null : scan.error !== null ? (
      <Empty size="compact">
        <EmptyHeader>
          <EmptyTitle>
            <T>Could not read this repository</T>
          </EmptyTitle>
          <EmptyDescription>{scan.error}</EmptyDescription>
        </EmptyHeader>
        <Button size="sm" variant="outline" onClick={() => scan.refresh()}>
          <T>Retry</T>
        </Button>
      </Empty>
    ) : (
      <div className="flex flex-1 items-center justify-center">
        <Spinner size="md" tone="muted" />
      </div>
    );

  const worktrees = data === null ? [] : sortWorktrees(data.worktrees);
  const branches = data === null ? [] : visibleBranches(data.branches, branchFilter);
  const branchCount = data?.branches.filter((branch) => !branch.isDefault).length;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className="flex h-10 min-h-10 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-2"
        data-surface-subheader
      >
        <ToggleGroup
          aria-label={gt`Shown`}
          value={[section]}
          onValueChange={(next) => {
            const value = next[0];
            if (value === "worktrees" || value === "branches" || value === "pull-requests") {
              setSection(value);
            }
          }}
        >
          <Toggle value="worktrees">
            <T>Worktrees</T>
            <Count count={data?.worktrees.length} />
          </Toggle>
          <Toggle value="branches">
            <T>Branches</T>
            <Count count={branchCount} />
          </Toggle>
          <Toggle value="pull-requests">
            <T>Pull requests</T>
            <Count count={pullRequests.data?.entries.length} />
          </Toggle>
        </ToggleGroup>
        <div className="flex items-center gap-1">
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={gt`Fetch remotes`}
            title={gt`Fetch and prune remotes, so merged and deleted branches show as such`}
            disabled={fetching || !canWrite}
            onClick={() => void fetchRemotes()}
          >
            {fetching ? <Spinner size="sm" /> : <CloudDownloadIcon />}
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={gt`Refresh`}
            disabled={scan.isPending}
            onClick={() => {
              scan.refresh();
              pullRequests.refresh();
            }}
          >
            <RotateCwIcon className={cn(scan.isPending && "animate-spin")} />
          </Button>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-2">
        {data !== null && section !== "pull-requests" ? (
          <p className="px-1 text-xs text-muted-foreground">
            {data.defaultBranch === null
              ? gt`No remote default branch, so merged state is unknown.`
              : gt`Merged means its work is on ${{ branch: data.defaultBranch }}: reachable, squash-merged, or its pull request merged.`}
          </p>
        ) : null}
        {section === "pull-requests" ? (
          <PullRequestList
            environmentId={environmentId}
            entries={pullRequests.data?.entries ?? null}
            error={
              pullRequests.error ??
              (pullRequests.data?.errors.map((failure) => failure.message).join("\n") || null)
            }
            branches={data?.branches ?? null}
            onClosed={() => pullRequests.refresh()}
          />
        ) : scanPending !== null ? (
          scanPending
        ) : section === "worktrees" ? (
          <ul className="flex flex-col gap-2">
            {worktrees.map((worktree) => (
              <WorktreeCard
                key={worktree.path}
                environmentId={environmentId}
                cwd={cwd}
                worktree={worktree}
                isCurrent={worktree.path === cwd}
                canWrite={canWrite}
                onRemove={(withBranch) => void onRemoveWorktree(worktree, withBranch)}
              />
            ))}
          </ul>
        ) : (
          <>
            <ToggleGroup
              aria-label={gt`Branch filter`}
              value={[branchFilter]}
              onValueChange={(next) => {
                const value = next[0];
                if (
                  value === "all" ||
                  value === "merged" ||
                  value === "gone" ||
                  value === "unattached"
                ) {
                  setBranchFilter(value);
                }
              }}
            >
              <Toggle value="all">
                <T>All</T>
              </Toggle>
              <Toggle value="merged">
                <T>Merged</T>
              </Toggle>
              <Toggle value="gone">
                <T>Remote gone</T>
              </Toggle>
              <Toggle value="unattached">
                <T>No worktree</T>
              </Toggle>
            </ToggleGroup>
            {branches.length === 0 ? (
              <p className="px-1 py-4 text-center text-xs text-muted-foreground">
                <T>No branches match.</T>
              </p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {branches.map((branch) => (
                  <BranchRow
                    key={branch.name}
                    environmentId={environmentId}
                    branch={branch}
                    canWrite={canWrite}
                    onDelete={() => void onDeleteBranch(branch)}
                  />
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </div>
  );
}

type Translate = ReturnType<typeof useGT>;

function riskLines(risk: WorkAtRisk, gt: Translate): string[] {
  if (holdsNothingAtRisk(risk)) return [gt`Everything in it is on a remote or merged.`];
  return [
    ...(risk.changedFiles > 0
      ? [gt`${{ count: risk.changedFiles }} uncommitted files will be lost.`]
      : []),
    ...(risk.unpushedCommits > 0
      ? [gt`${{ count: risk.unpushedCommits }} commits exist nowhere else and will be lost.`]
      : []),
  ];
}

function threadLines(threads: ReadonlyArray<RepoCleanupThread>, gt: Translate): string[] {
  const active = threads.filter((thread) => thread.archivedAt === null);
  return active.length === 0
    ? []
    : [
        gt`Still used by ${{ count: active.length }} open threads: ${{ titles: active.map((thread) => thread.title).join(", ") }}`,
      ];
}

function Count(props: { readonly count: number | undefined }) {
  if (!props.count) return null;
  return (
    <span className="ml-1 rounded-full bg-foreground/8 px-1.5 text-2xs leading-4 font-medium tabular-nums">
      {props.count}
    </span>
  );
}

function WorktreeCard(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly worktree: RepoCleanupWorktree;
  readonly isCurrent: boolean;
  readonly canWrite: boolean;
  readonly onRemove: (withBranch: boolean) => void;
}) {
  const { environmentId, cwd, worktree, isCurrent } = props;
  const gt = useGT();
  const risk = worktreeWorkAtRisk(worktree);
  const removable = !worktree.isMain && !isCurrent && props.canWrite;
  return (
    <li className="flex flex-col gap-1.5 rounded-lg border border-border/70 bg-card px-2.5 py-2">
      <div className="flex min-w-0 items-start gap-2">
        <FolderGit2Icon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
        <div className="flex min-w-0 flex-1 flex-col">
          <Hint
            hint={worktree.path}
            path
            render={<span className="truncate text-sm font-medium" />}
          >
            {formatWorktreePathForDisplay(worktree.path)}
          </Hint>
          <span className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
            <GitBranchIcon className="size-3 shrink-0" />
            <span className="truncate">{worktree.branch ?? gt`Detached HEAD`}</span>
          </span>
        </div>
        {worktree.missing ? null : (
          <WorktreeSize environmentId={environmentId} cwd={cwd} path={worktree.path} />
        )}
        {worktree.isMain || isCurrent ? null : (
          <Menu>
            <MenuTrigger
              render={<Button size="icon-xs" variant="ghost" aria-label={gt`Worktree actions`} />}
            >
              <EllipsisIcon />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem disabled={!removable} onClick={() => props.onRemove(false)}>
                <Trash2Icon />
                {worktree.missing ? <T>Forget missing worktree</T> : <T>Remove worktree</T>}
              </MenuItem>
              {worktree.branch !== null ? (
                <MenuItem disabled={!removable} onClick={() => props.onRemove(true)}>
                  <Trash2Icon />
                  <T>Remove worktree and delete branch</T>
                </MenuItem>
              ) : null}
            </MenuPopup>
          </Menu>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {worktree.isMain ? <Badge variant="outline">{gt`Main checkout`}</Badge> : null}
        {isCurrent ? <Badge variant="info">{gt`This thread`}</Badge> : null}
        {worktree.missing ? <Badge variant="warning">{gt`Folder missing`}</Badge> : null}
        {worktree.locked ? <Badge variant="outline">{gt`Locked`}</Badge> : null}
        <RiskBadges risk={risk} />
        {worktree.merged ? <Badge variant="success">{gt`Merged`}</Badge> : null}
        <PullRequestBadge pullRequest={worktree.pullRequest} />
        <LastCommit lastCommit={worktree.lastCommit} />
      </div>
      {worktree.isMain ? null : (
        <ThreadList environmentId={environmentId} threads={worktree.threads} />
      )}
    </li>
  );
}

function WorktreeSize(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly path: string;
}) {
  const gt = useGT();
  const size = useEnvironmentQuery(
    repoCleanupEnvironment.measure({
      environmentId: props.environmentId,
      input: { cwd: props.cwd, worktreePath: props.path },
    }),
  );
  return (
    <Hint
      hint={gt`Disk space freed by removing it`}
      render={
        <span className="shrink-0 pt-0.5 text-xs font-medium tabular-nums text-muted-foreground" />
      }
    >
      {size.data === null ? (
        size.error === null ? (
          <Spinner size="sm" tone="muted" />
        ) : (
          "?"
        )
      ) : size.data.bytes === null ? (
        "?"
      ) : (
        formatBytes(size.data.bytes)
      )}
    </Hint>
  );
}

function RiskBadges(props: { readonly risk: WorkAtRisk }) {
  const gt = useGT();
  const { risk } = props;
  if (holdsNothingAtRisk(risk)) {
    return <Badge variant="success">{gt`Nothing unsaved`}</Badge>;
  }
  return (
    <>
      {risk.changedFiles > 0 ? (
        <Badge variant="warning">{gt`${{ count: risk.changedFiles }} uncommitted`}</Badge>
      ) : null}
      {risk.unpushedCommits > 0 ? (
        <Badge variant="warning">{gt`${{ count: risk.unpushedCommits }} unpushed`}</Badge>
      ) : null}
    </>
  );
}

function PullRequestBadge(props: { readonly pullRequest: RepoCleanupPullRequest | null }) {
  const gt = useGT();
  const pr = props.pullRequest;
  if (pr === null) return null;
  const variant = pr.state === "merged" ? "success" : pr.state === "open" ? "info" : "outline";
  const state = pr.state === "merged" ? gt`merged` : pr.state === "open" ? gt`open` : gt`closed`;
  return (
    <Badge
      variant={variant}
      render={<a href={pr.url} target="_blank" rel="noreferrer" aria-label={pr.title} />}
    >
      <PullRequestGlyph.pullRequest />#{pr.number} {state}
    </Badge>
  );
}

function LastCommit(props: { readonly lastCommit: RepoCleanupWorktree["lastCommit"] }) {
  const gt = useGT();
  if (props.lastCommit === null) return null;
  return (
    <Hint
      hint={props.lastCommit.subject}
      render={<span className="text-xs text-muted-foreground" />}
    >
      {gt`Last commit ${{ age: formatRelativeTimeLabel(props.lastCommit.committedAt, mSource) }}`}
    </Hint>
  );
}

function ThreadList(props: {
  readonly environmentId: EnvironmentId;
  readonly threads: ReadonlyArray<RepoCleanupThread>;
}) {
  const gt = useGT();
  if (props.threads.length === 0) {
    return <p className="text-xs text-muted-foreground">{gt`No thread uses it`}</p>;
  }
  return (
    <ul className="flex flex-col gap-0.5 border-t border-border/50 pt-1.5 text-xs">
      {props.threads.map((thread) => (
        <li key={thread.threadId} className="flex min-w-0 items-center gap-1.5">
          <Link
            to="/$environmentId/$threadId"
            params={buildThreadRouteParams({
              environmentId: props.environmentId,
              threadId: thread.threadId,
            })}
            className="min-w-0 truncate underline-offset-2 hover:underline"
          >
            {thread.title}
          </Link>
          <span className="shrink-0 text-muted-foreground">
            {thread.archivedAt === null
              ? gt`active ${{ age: formatRelativeTimeLabel(thread.updatedAt, mSource) }}`
              : gt`archived ${{ age: formatRelativeTimeLabel(thread.archivedAt, mSource) }}`}
          </span>
        </li>
      ))}
    </ul>
  );
}

function BranchRow(props: {
  readonly environmentId: EnvironmentId;
  readonly branch: RepoCleanupBranch;
  readonly canWrite: boolean;
  readonly onDelete: () => void;
}) {
  const { branch } = props;
  const gt = useGT();
  return (
    <li className="flex flex-col gap-1 rounded-lg border border-border/70 bg-card px-2.5 py-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <GitBranchIcon className="size-3.5 shrink-0 text-muted-foreground" />
        <Hint
          hint={branch.name}
          render={<span className="min-w-0 flex-1 truncate text-sm font-medium" />}
        >
          {branch.name}
        </Hint>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={gt`Delete branch`}
          title={
            branch.worktreePath === null
              ? gt`Delete branch`
              : gt`Checked out in a worktree; remove that first`
          }
          disabled={!props.canWrite || branch.worktreePath !== null}
          onClick={props.onDelete}
        >
          <Trash2Icon />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <RiskBadges risk={branchWorkAtRisk(branch)} />
        {branch.merged ? <Badge variant="success">{gt`Merged`}</Badge> : null}
        {branch.upstreamGone ? (
          <Badge variant="outline">{gt`Remote branch deleted`}</Badge>
        ) : branch.upstream === null ? (
          <Badge variant="outline">{gt`Local only`}</Badge>
        ) : null}
        {branch.worktreePath !== null ? (
          <Badge variant="outline" title={branch.worktreePath}>
            {gt`In ${{ name: formatWorktreePathForDisplay(branch.worktreePath) }}`}
          </Badge>
        ) : null}
        <PullRequestBadge pullRequest={branch.pullRequest} />
        <LastCommit lastCommit={branch.lastCommit} />
      </div>
      {branch.threads.length > 0 ? (
        <ThreadList environmentId={props.environmentId} threads={branch.threads} />
      ) : null}
    </li>
  );
}

function PullRequestList(props: {
  readonly environmentId: EnvironmentId;
  readonly entries: ReadonlyArray<PullRequestListEntry> | null;
  readonly error: string | null;
  /** Null until the scan has read the local branches. */
  readonly branches: ReadonlyArray<RepoCleanupBranch> | null;
  readonly onClosed: () => void;
}) {
  const nowMs = Date.parse(`${useNowMinute()}:00Z`);
  if (props.entries === null) {
    return props.error === null ? (
      <div className="flex justify-center py-6">
        <Spinner size="md" tone="muted" />
      </div>
    ) : (
      <p className="px-1 py-4 text-center text-xs text-muted-foreground">{props.error}</p>
    );
  }
  if (props.entries.length === 0 && props.error !== null) {
    return (
      <p className="whitespace-pre-line px-1 py-4 text-center text-xs text-muted-foreground">
        {props.error}
      </p>
    );
  }
  if (props.entries.length === 0) {
    return (
      <p className="px-1 py-4 text-center text-xs text-muted-foreground">
        <T>You have no open pull requests in this project.</T>
      </p>
    );
  }
  return (
    <ul className="flex flex-col gap-1.5">
      {sortPullRequestsByActivity(props.entries).map((entry) => (
        <PullRequestRow
          key={`${entry.repository}#${entry.number}`}
          environmentId={props.environmentId}
          entry={entry}
          branch={
            props.branches === null
              ? undefined
              : (props.branches.find((branch) => branch.name === entry.headBranch) ?? null)
          }
          idleDays={daysSince(entry.updatedAt, nowMs)}
          onClosed={props.onClosed}
        />
      ))}
    </ul>
  );
}

function PullRequestRow(props: {
  readonly environmentId: EnvironmentId;
  readonly entry: PullRequestListEntry;
  /** Null when there is no local branch; undefined until the scan has read them. */
  readonly branch: RepoCleanupBranch | null | undefined;
  readonly idleDays: number;
  readonly onClosed: () => void;
}) {
  const { entry, branch, idleDays } = props;
  const gt = useGT();
  const canAct = useAtomValue(pullRequestEnvironment.runAction.permissionAtom(props.environmentId));
  const { actionPending, perform } = usePullRequestActionRunner({
    environmentId: props.environmentId,
    reference: {
      projectId: entry.projectId,
      host: entry.host,
      repository: entry.repository,
      number: entry.number,
    },
    terminology: sourceControlClients.get(entry.provider).changeRequest,
    onSuccess: props.onClosed,
  });
  const close = async () => {
    const lines = [
      gt`Close #${{ number: entry.number }} ${{ title: entry.title }}?`,
      gt`Its branch ${{ branch: entry.headBranch }} stays on the remote and can be reopened.`,
    ];
    if (await confirm(lines.join("\n"))) await perform("close");
  };
  return (
    <li className="flex flex-col gap-1 rounded-lg border border-border/70 bg-card px-2.5 py-1.5">
      <div className="flex min-w-0 items-center gap-2">
        <PullRequestGlyph.pullRequest className="size-3.5 shrink-0 text-muted-foreground" />
        <a
          href={entry.url}
          target="_blank"
          rel="noreferrer"
          className="min-w-0 flex-1 truncate text-sm font-medium underline-offset-2 hover:underline"
        >
          #{entry.number} {entry.title}
        </a>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={gt`Close pull request`}
          title={gt`Close pull request`}
          disabled={!canAct || actionPending}
          onClick={() => void close()}
        >
          {actionPending ? <Spinner size="sm" /> : <Trash2Icon />}
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-1">
        {idleDays >= STALE_PULL_REQUEST_DAYS ? (
          <Badge variant="warning">{gt`No activity for ${{ count: idleDays }} days`}</Badge>
        ) : null}
        {entry.isDraft ? <Badge variant="outline">{gt`Draft`}</Badge> : null}
        {entry.mergeability === "conflicting" ? (
          <Badge variant="error">{gt`Conflicts`}</Badge>
        ) : null}
        {entry.checksState === "failing" ? (
          <Badge variant="error">{gt`Checks failing`}</Badge>
        ) : null}
        {entry.reviewDecision === "approved" ? (
          <Badge variant="success">{gt`Approved`}</Badge>
        ) : entry.reviewDecision === "changes-requested" ? (
          <Badge variant="warning">{gt`Changes requested`}</Badge>
        ) : null}
        {branch === undefined ? null : branch === null ? (
          <Badge variant="outline">{gt`No local branch`}</Badge>
        ) : branch.worktreePath !== null ? (
          <Badge variant="outline" title={branch.worktreePath}>
            {gt`In ${{ name: formatWorktreePathForDisplay(branch.worktreePath) }}`}
          </Badge>
        ) : null}
        {branch && branch.unpushedCommits > 0 && !branch.merged ? (
          <Badge variant="warning">{gt`${{ count: branch.unpushedCommits }} unpushed`}</Badge>
        ) : null}
        {idleDays < STALE_PULL_REQUEST_DAYS ? (
          <span className="text-xs text-muted-foreground">
            {gt`Updated ${{ age: formatRelativeTimeLabel(entry.updatedAt, mSource) }}`}
          </span>
        ) : null}
      </div>
      {branch && branch.threads.length > 0 ? (
        <ThreadList environmentId={props.environmentId} threads={branch.threads} />
      ) : null}
    </li>
  );
}

/** Hover text for a truncated or terse label. */
function Hint(props: {
  readonly hint: string;
  readonly path?: boolean;
  readonly render: ReactElement;
  readonly children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={props.render}>{props.children}</TooltipTrigger>
      <TooltipPopup variant={props.path ? "path" : "default"}>{props.hint}</TooltipPopup>
    </Tooltip>
  );
}
