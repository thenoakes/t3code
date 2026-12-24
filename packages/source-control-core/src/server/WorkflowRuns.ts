// Fork: what a host's driver offers the GitHub tab: a repository's CI runs, their jobs and logs.
import type {
  GithubRun,
  GithubRunJob,
  GithubRunsError,
  GithubRunsRepository,
} from "@t3tools/contracts/githubRuns";
import type * as Effect from "effect/Effect";

interface WorkflowRunsTarget {
  /** The checkout's remote; the driver reads the host and repository from it. */
  readonly remoteUrl: string;
}

export interface WorkflowRunsApi {
  /** Meant for polling: unchanged answers are revalidated, not sent again. */
  readonly list: (input: WorkflowRunsTarget) => Effect.Effect<
    {
      readonly repository: GithubRunsRepository;
      readonly runs: ReadonlyArray<GithubRun>;
    },
    GithubRunsError
  >;
  readonly jobs: (
    input: WorkflowRunsTarget & { readonly runId: number; readonly attempt: number },
  ) => Effect.Effect<ReadonlyArray<GithubRunJob>, GithubRunsError>;
  /** The log up to the job's last error, or null when the host holds no log for it. */
  readonly jobLogExcerpt: (
    input: WorkflowRunsTarget & { readonly jobId: number },
  ) => Effect.Effect<string | null, GithubRunsError>;
  readonly rerun: (
    input: WorkflowRunsTarget & { readonly runId: number; readonly failedOnly: boolean },
  ) => Effect.Effect<void, GithubRunsError>;
}
