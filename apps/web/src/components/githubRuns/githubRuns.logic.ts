// Fork: pure helpers for the GitHub tab and its rows in the thread details card.
import type { GithubRun, GithubRunJob, GithubRunsState } from "@t3tools/contracts/githubRuns";

const UNFINISHED: ReadonlySet<GithubRun["status"]> = new Set(["queued", "waiting", "running"]);
/** A failure nobody re-ran in this long, often a workflow since deleted, stops being news. */
const PROBLEM_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface GithubRunGroups {
  readonly active: ReadonlyArray<GithubRun>;
  /** Each workflow's last result, failures first. */
  readonly latest: ReadonlyArray<GithubRun>;
  readonly earlier: ReadonlyArray<GithubRun>;
}

/** Runs come newest first and stay so within each group. */
export function groupRuns(
  runs: ReadonlyArray<GithubRun>,
  defaultBranch: string | null,
): GithubRunGroups {
  const active = runs.filter((run) => UNFINISHED.has(run.status));
  const latest = new Map<number, GithubRun>();
  for (const run of runs) {
    // A skipped or cancelled run says nothing about whether the workflow works.
    if (UNFINISHED.has(run.status) || run.status === "skipped" || run.status === "cancelled")
      continue;
    const current = latest.get(run.workflowId);
    // A pass on some other branch must not hide a failure on the default one.
    if (
      current === undefined ||
      (current.branch !== defaultBranch && run.branch === defaultBranch)
    ) {
      latest.set(run.workflowId, run);
    }
  }
  const shown = new Set(latest.values());
  return {
    active,
    latest: [
      ...runs.filter((run) => shown.has(run) && run.status === "failure"),
      ...runs.filter((run) => shown.has(run) && run.status !== "failure"),
    ],
    earlier: runs.filter((run) => !UNFINISHED.has(run.status) && !shown.has(run)),
  };
}

/** What the thread details card shows: failed workflows, then runs still going. */
export function notableRuns(state: GithubRunsState, nowMs: number): ReadonlyArray<GithubRun> {
  const { active, latest } = groupRuns(
    state.runs.filter((run) => !run.onPullRequest),
    state.repository?.defaultBranch ?? null,
  );
  return [
    ...latest.filter(
      (run) => run.status === "failure" && nowMs - Date.parse(run.startedAt) < PROBLEM_AGE_MS,
    ),
    ...active,
  ];
}

export function elapsedMs(
  timed: { readonly startedAt: string | null; readonly completedAt: string | null },
  nowMs: number,
): number | null {
  if (timed.startedAt === null) return null;
  const end = timed.completedAt === null ? nowMs : Date.parse(timed.completedAt);
  return Math.max(0, end - Date.parse(timed.startedAt));
}

/** The message that asks this thread's agent to fix a failed run. */
export function fixRunPrompt(
  run: GithubRun,
  jobs: ReadonlyArray<GithubRunJob>,
  excerpt: string | null,
): string {
  const failed = jobs.filter((job) => job.status === "failure");
  const names = failed
    .map((job) => (job.failedStep === null ? job.name : `${job.name} (step: ${job.failedStep})`))
    .join(", ");
  const from = run.branch === null ? run.event : `${run.event} on ${run.branch}`;
  const lines = [
    `The GitHub Actions workflow "${run.workflowName}" failed. Find the cause and fix it.`,
    "",
    `- Run: ${run.url}`,
    `- Started by: ${from} at ${run.sha.slice(0, 12)}`,
    ...(names === "" ? [] : [`- Failed: ${names}`]),
  ];
  if (excerpt !== null && excerpt.trim() !== "") {
    const longestFence = Math.max(
      2,
      ...[...excerpt.matchAll(/`{3,}/g)].map(([ticks]) => ticks.length),
    );
    const fence = "`".repeat(longestFence + 1);
    lines.push("", "Log up to the error:", "", fence, excerpt, fence);
  }
  return `${lines.join("\n")}\n`;
}
