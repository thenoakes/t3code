// Fork: the GitHub tab. A repository's Actions runs, led by the ones no pull request shows.
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { GithubRun, GithubRunJob, GithubRunsState } from "@t3tools/contracts/githubRuns";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useAtomValue } from "@effect/atom-react";
import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import { formatDuration } from "@t3tools/shared/orchestrationTimingCopy";
import { T, useGT, useMessages } from "gt-react";
import { ChevronRightIcon, ExternalLinkIcon, RotateCwIcon, WrenchIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useOpenLink } from "~/browser/useOpenLink";
import { useComposerHandleContext } from "~/composerHandleContext";
import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import { githubRunsEnvironment } from "~/state/githubRuns";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";

import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { elapsedMs, fixRunPrompt, groupRuns } from "./githubRuns.logic";
import { GithubRunStatusIcon } from "./GithubRunStatusIcon";
import { useGithubRunsViewStore, useOpenGithubRun } from "./githubRunsViewStore";

const EARLIER_PAGE = 10;

interface PanelProps {
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
  readonly cwd: string;
}

export function GithubPanel(props: PanelProps) {
  const query = useEnvironmentQuery(
    githubRunsEnvironment.state({
      environmentId: props.environmentId,
      input: { cwd: props.cwd },
    }),
  );
  if (query.data === null) {
    return query.error === null ? (
      <div className="flex flex-1 items-center justify-center">
        <Spinner size="md" tone="muted" />
      </div>
    ) : (
      <Notice title={<T>Could not read GitHub</T>} detail={query.error} />
    );
  }
  if (!query.data.supported) {
    return (
      <Notice
        title={<T>No GitHub repository</T>}
        detail={query.data.error ?? <T>This folder's remote is not on GitHub.</T>}
      />
    );
  }
  return <Runs {...props} state={query.data} />;
}

function Notice(props: {
  readonly title: ReactNode;
  readonly detail: ReactNode;
  readonly children?: ReactNode;
}) {
  return (
    <Empty size="compact">
      <EmptyHeader>
        <EmptyTitle>{props.title}</EmptyTitle>
        <EmptyDescription>{props.detail}</EmptyDescription>
      </EmptyHeader>
      {props.children}
    </Empty>
  );
}

function Runs(props: PanelProps & { readonly state: GithubRunsState }) {
  const { environmentId, threadRef, state } = props;
  const gt = useGT();
  const [showAll, setShowAll] = useState(false);
  const [earlierShown, setEarlierShown] = useState(EARLIER_PAGE);
  const openRun = useOpenGithubRun(threadRef);
  const setOpenRun = useGithubRunsViewStore((store) => store.setOpenRun);
  const openLink = useOpenLink(threadRef);
  const refresh = useAtomCommand(githubRunsEnvironment.refresh, { reportFailure: true });
  const { repository } = state;
  const runs = showAll ? state.runs : state.runs.filter((run) => !run.onPullRequest);
  const { active, latest, earlier } = groupRuns(runs, repository?.defaultBranch ?? null);
  // A run opened from elsewhere may be further back than the rows shown.
  const visible = Math.max(earlierShown, earlier.findIndex((run) => run.id === openRun) + 1);

  const row = (run: GithubRun) => (
    <RunRow
      key={run.id}
      {...props}
      run={run}
      open={run.id === openRun}
      onToggle={() => setOpenRun(threadRef, run.id === openRun ? null : run.id)}
    />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className="flex h-10 min-h-10 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-2"
        data-surface-subheader
      >
        <ToggleGroup
          aria-label={gt`Runs shown`}
          value={[showAll ? "all" : "other"]}
          onValueChange={(next) => {
            if (next[0] === "other" || next[0] === "all") setShowAll(next[0] === "all");
          }}
        >
          <Toggle value="other">
            <T>Not on a PR</T>
          </Toggle>
          <Toggle value="all">
            <T>All</T>
          </Toggle>
        </ToggleGroup>
        <div className="flex min-w-0 items-center gap-1">
          {repository === null ? null : (
            <Button
              size="sm"
              variant="ghost"
              title={gt`Open Actions on GitHub`}
              onClick={(event) => void openLink(`${repository.url}/actions`, { event })}
            >
              <span className="min-w-0 truncate" dir="ltr">
                {repository.name}
              </span>
              <ExternalLinkIcon />
            </Button>
          )}
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={gt`Refresh`}
            onClick={() => void refresh({ environmentId, input: {} })}
          >
            <RotateCwIcon />
          </Button>
        </div>
      </div>
      {state.error === null ? null : (
        <p className="border-b border-border/60 px-3 py-2 text-xs text-warning-foreground">
          {state.error}
        </p>
      )}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-2">
        {runs.length === 0 && state.error === null ? (
          <Notice
            title={<T>No runs</T>}
            detail={
              state.runs.length === 0 ? (
                <T>This repository has no GitHub Actions runs.</T>
              ) : (
                <T>Every recent run belongs to a pull request.</T>
              )
            }
          />
        ) : null}
        <RunSection title={gt`In progress`}>{active.map(row)}</RunSection>
        <RunSection title={gt`Latest per workflow`}>{latest.map(row)}</RunSection>
        <RunSection title={gt`Earlier`}>{earlier.slice(0, visible).map(row)}</RunSection>
        {earlier.length > visible ? (
          <Button size="sm" variant="ghost" onClick={() => setEarlierShown(visible + EARLIER_PAGE)}>
            <T>Show more</T>
          </Button>
        ) : null}
      </div>
    </div>
  );
}

function RunSection(props: {
  readonly title: string;
  readonly children: ReadonlyArray<ReactNode>;
}) {
  if (props.children.length === 0) return null;
  return (
    <section aria-label={props.title} className="flex flex-col gap-0.5">
      <h3 className="px-2 pb-0.5 text-xs font-medium text-muted-foreground">{props.title}</h3>
      <ul className="flex flex-col gap-0.5">{props.children}</ul>
    </section>
  );
}

function RunRow(
  props: PanelProps & {
    readonly run: GithubRun;
    readonly open: boolean;
    readonly onToggle: () => void;
  },
) {
  const { run, open } = props;
  const messages = useMessages();
  const nowMs = Date.parse(useNowMinute());
  return (
    <li className={cn("rounded-lg", open && "bg-foreground/4")}>
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full min-w-0 cursor-pointer items-start gap-2 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-foreground/4 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onClick={props.onToggle}
      >
        <GithubRunStatusIcon status={run.status} className="mt-0.5" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-baseline gap-1.5 text-sm">
            <span className="truncate font-medium" dir="auto">
              {run.workflowName}
            </span>
            <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
              #{run.number}
            </span>
          </span>
          <span className={cn("text-xs text-muted-foreground", open ? "break-words" : "truncate")}>
            <bdi>{run.event}</bdi>
            {run.branch === null ? null : (
              <>
                {" · "}
                <bdi>{run.branch}</bdi>
              </>
            )}
            {" · "}
            <bdi>{run.title}</bdi>
          </span>
        </span>
        <span className="shrink-0 pt-0.5 text-xs text-muted-foreground tabular-nums">
          {formatRelativeTimeLabel(run.startedAt, messages, nowMs)}
        </span>
        <ChevronRightIcon
          aria-hidden
          className={cn("mt-1 size-3 shrink-0 text-muted-foreground", open && "rotate-90")}
        />
      </button>
      {open ? <RunDetails {...props} /> : null}
    </li>
  );
}

function RunDetails(props: PanelProps & { readonly run: GithubRun }) {
  const { environmentId, threadRef, cwd, run } = props;
  const gt = useGT();
  const composer = useComposerHandleContext();
  const openLink = useOpenLink(threadRef);
  const rerun = useAtomCommand(githubRunsEnvironment.rerun, { reportFailure: true });
  const canRerun = useAtomValue(githubRunsEnvironment.rerun.permissionAtom(environmentId));
  const [rerunning, setRerunning] = useState(false);
  const query = useEnvironmentQuery(
    githubRunsEnvironment.jobs({
      environmentId,
      input: { cwd, runId: run.id, attempt: run.attempt },
    }),
  );
  const jobs = query.data?.jobs ?? [];
  const firstFailed = jobs.find((job) => job.status === "failure") ?? null;
  const log = useEnvironmentQuery(
    firstFailed === null
      ? null
      : githubRunsEnvironment.jobLog({ environmentId, input: { cwd, jobId: firstFailed.id } }),
  );
  const excerpt = log.data?.excerpt ?? null;
  const failed = run.status === "failure";
  const finished = run.completedAt !== null;

  const onFix = () => {
    const inserted = composer?.current?.insertTextAtEnd(fixRunPrompt(run, jobs, excerpt), {
      ensureLeadingBoundary: true,
    });
    if (inserted !== true) {
      toastManager.add({
        type: "error",
        title: gt`Unable to add to chat`,
        description: gt`The composer is busy; try again once it is ready.`,
      });
    }
  };
  const onRerun = async (failedOnly: boolean) => {
    setRerunning(true);
    const result = await rerun({ environmentId, input: { cwd, runId: run.id, failedOnly } });
    setRerunning(false);
    if (result._tag === "Success") {
      toastManager.add({ type: "success", title: gt`Re-running ${{ name: run.workflowName }}` });
    }
  };

  return (
    <div className="flex flex-col gap-2 pr-2 pb-2 pl-8">
      {query.data !== null ? (
        <ul className="flex flex-col gap-1">
          {jobs.map((job) => (
            <JobRow
              key={job.id}
              job={job}
              onOpen={(event) => {
                if (job.url !== null) void openLink(job.url, { event });
              }}
            />
          ))}
        </ul>
      ) : query.error === null ? (
        <Spinner size="sm" tone="muted" />
      ) : (
        <p className="text-xs text-muted-foreground">{query.error}</p>
      )}
      {firstFailed === null ? null : excerpt !== null ? (
        <pre
          aria-label={gt`Log up to the error`}
          tabIndex={0}
          className="max-h-60 overflow-auto rounded-md border border-border/60 bg-background p-2 font-mono text-2xs leading-4"
        >
          {excerpt}
        </pre>
      ) : log.isPending ? (
        <Spinner size="sm" tone="muted" />
      ) : (
        <p className="text-xs text-muted-foreground">
          {log.error ?? <T>GitHub has no log for this job.</T>}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {failed ? (
          <Button size="xs" disabled={query.data === null || log.isPending} onClick={onFix}>
            <WrenchIcon />
            <T>Fix in this thread</T>
          </Button>
        ) : null}
        {finished ? (
          <Button
            size="xs"
            variant="outline"
            disabled={rerunning || !canRerun}
            onClick={() => void onRerun(failed)}
          >
            <RotateCwIcon />
            {failed ? <T>Re-run failed jobs</T> : <T>Re-run</T>}
          </Button>
        ) : null}
        <Button size="xs" variant="outline" onClick={(event) => void openLink(run.url, { event })}>
          <ExternalLinkIcon />
          <T>Open on GitHub</T>
        </Button>
      </div>
    </div>
  );
}

function JobRow(props: {
  readonly job: GithubRunJob;
  readonly onOpen: (event: React.MouseEvent) => void;
}) {
  const { job } = props;
  const messages = useMessages();
  const nowMs = Date.parse(useNowMinute());
  // The clock ticks each minute, so a running job shows no time of its own.
  const elapsed = job.completedAt === null ? null : elapsedMs(job, nowMs);
  return (
    <li>
      <button
        type="button"
        disabled={job.url === null}
        className="flex w-full min-w-0 cursor-pointer items-center gap-2 text-left text-xs outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        onClick={props.onOpen}
      >
        <GithubRunStatusIcon status={job.status} className="size-3.5" />
        <span className="min-w-0 flex-1 truncate" dir="auto">
          {job.name}
          {job.failedStep === null ? null : (
            <span className="text-muted-foreground">
              {" · "}
              <bdi>{job.failedStep}</bdi>
            </span>
          )}
        </span>
        {elapsed === null || job.status === "skipped" ? null : (
          <span className="shrink-0 text-muted-foreground tabular-nums">
            {formatDuration(elapsed, messages)}
          </span>
        )}
      </button>
    </li>
  );
}
