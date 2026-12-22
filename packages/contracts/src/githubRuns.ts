// Fork: GitHub Actions runs of a repository, for the GitHub tab and the thread details card.
import * as Rpc from "effect/rpc/Rpc";
import * as Schema from "effect/Schema";
import { NonBlankString, PositiveInt } from "./baseSchemas.ts";
import {
  AuthOrchestrationReadScope,
  AuthSourceControlWriteScope,
  EnvironmentAuthorizationError,
} from "./auth.ts";
import type { NexusRpcPolicies } from "./forkRpcPolicy.ts";

export const GithubRunStatus = Schema.Literals([
  "queued",
  /** Held for an approval or a deployment rule. */
  "waiting",
  "running",
  "success",
  "failure",
  "cancelled",
  "skipped",
  "neutral",
]);
export type GithubRunStatus = typeof GithubRunStatus.Type;

export const GithubRun = Schema.Struct({
  id: PositiveInt,
  workflowId: PositiveInt,
  workflowName: Schema.String,
  /** The commit's subject, or the name the workflow gives its runs. */
  title: Schema.String,
  number: PositiveInt,
  /** Counts up each time the run is re-run. */
  attempt: PositiveInt,
  /** What started it, such as `push`, `schedule` or `workflow_dispatch`. */
  event: Schema.String,
  /** A branch, or a tag for a run a tag started. */
  branch: Schema.NullOr(Schema.String),
  sha: Schema.String,
  status: GithubRunStatus,
  startedAt: Schema.String,
  completedAt: Schema.NullOr(Schema.String),
  url: Schema.String,
  /** A pull request already shows this run among its checks. */
  onPullRequest: Schema.Boolean,
});
export type GithubRun = typeof GithubRun.Type;

export const GithubRunsRepository = Schema.Struct({
  /** `owner/name`. */
  name: Schema.String,
  url: Schema.String,
  defaultBranch: Schema.String,
});
export type GithubRunsRepository = typeof GithubRunsRepository.Type;

export const GithubRunsState = Schema.Struct({
  /** False when the folder's remote is not on GitHub. */
  supported: Schema.Boolean,
  repository: Schema.NullOr(GithubRunsRepository),
  /** Newest first. After a failed read, the runs last read. */
  runs: Schema.Array(GithubRun),
  error: Schema.NullOr(Schema.String),
});
export type GithubRunsState = typeof GithubRunsState.Type;

export const GithubRunsInput = Schema.Struct({ cwd: NonBlankString });
export type GithubRunsInput = typeof GithubRunsInput.Type;

export const GithubRunJob = Schema.Struct({
  id: PositiveInt,
  name: Schema.String,
  status: GithubRunStatus,
  startedAt: Schema.NullOr(Schema.String),
  completedAt: Schema.NullOr(Schema.String),
  url: Schema.NullOr(Schema.String),
  /** The first step that failed. */
  failedStep: Schema.NullOr(Schema.String),
});
export type GithubRunJob = typeof GithubRunJob.Type;

export const GithubRunJobsInput = Schema.Struct({
  cwd: NonBlankString,
  runId: PositiveInt,
  attempt: PositiveInt,
});
export type GithubRunJobsInput = typeof GithubRunJobsInput.Type;

export const GithubRunJobsResult = Schema.Struct({ jobs: Schema.Array(GithubRunJob) });
export type GithubRunJobsResult = typeof GithubRunJobsResult.Type;

export const GithubRunJobLogInput = Schema.Struct({ cwd: NonBlankString, jobId: PositiveInt });
export type GithubRunJobLogInput = typeof GithubRunJobLogInput.Type;

export const GithubRunJobLogResult = Schema.Struct({
  /** The lines up to the job's last error; null when GitHub holds no log for it. */
  excerpt: Schema.NullOr(Schema.String),
});
export type GithubRunJobLogResult = typeof GithubRunJobLogResult.Type;

export const GithubRunRerunInput = Schema.Struct({
  cwd: NonBlankString,
  runId: PositiveInt,
  /** Only the failed jobs and those that depend on them. */
  failedOnly: Schema.Boolean,
});
export type GithubRunRerunInput = typeof GithubRunRerunInput.Type;

export class GithubRunsError extends Schema.TaggedError<GithubRunsError>()("GithubRunsError", {
  operation: Schema.String,
  detail: Schema.String,
}) {
  override get message(): string {
    return this.detail;
  }
}

export const GITHUB_RUNS_WS_METHODS = {
  githubRunsSubscribe: "githubRuns.subscribe",
  githubRunsRefresh: "githubRuns.refresh",
  githubRunsJobs: "githubRuns.jobs",
  githubRunsJobLog: "githubRuns.jobLog",
  githubRunsRerun: "githubRuns.rerun",
} as const;

const GithubRunsRpcError = Schema.Union([GithubRunsError, EnvironmentAuthorizationError]);

export const GITHUB_RUNS_RPCS = [
  Rpc.make(GITHUB_RUNS_WS_METHODS.githubRunsSubscribe, {
    payload: GithubRunsInput,
    success: GithubRunsState,
    error: EnvironmentAuthorizationError,
    stream: true,
  }),
  Rpc.make(GITHUB_RUNS_WS_METHODS.githubRunsRefresh, {
    payload: Schema.Struct({}),
    error: EnvironmentAuthorizationError,
  }),
  Rpc.make(GITHUB_RUNS_WS_METHODS.githubRunsJobs, {
    payload: GithubRunJobsInput,
    success: GithubRunJobsResult,
    error: GithubRunsRpcError,
  }),
  Rpc.make(GITHUB_RUNS_WS_METHODS.githubRunsJobLog, {
    payload: GithubRunJobLogInput,
    success: GithubRunJobLogResult,
    error: GithubRunsRpcError,
  }),
  Rpc.make(GITHUB_RUNS_WS_METHODS.githubRunsRerun, {
    payload: GithubRunRerunInput,
    error: GithubRunsRpcError,
  }),
] as const;

// Reads as pull requests are read; re-runs as their checks are.
export const GITHUB_RUNS_RPC_POLICIES = {
  [GITHUB_RUNS_WS_METHODS.githubRunsSubscribe]: {
    scope: AuthOrchestrationReadScope,
    aggregate: "review",
  },
  [GITHUB_RUNS_WS_METHODS.githubRunsRefresh]: {
    scope: AuthOrchestrationReadScope,
    aggregate: "review",
  },
  [GITHUB_RUNS_WS_METHODS.githubRunsJobs]: {
    scope: AuthOrchestrationReadScope,
    aggregate: "review",
  },
  [GITHUB_RUNS_WS_METHODS.githubRunsJobLog]: {
    scope: AuthOrchestrationReadScope,
    aggregate: "review",
  },
  [GITHUB_RUNS_WS_METHODS.githubRunsRerun]: {
    scope: AuthSourceControlWriteScope,
    guarded: true,
    aggregate: "review",
  },
} as const satisfies NexusRpcPolicies<typeof GITHUB_RUNS_WS_METHODS>;
