// Fork: a repository's Actions runs, for the GitHub tab.
import { GithubRunsError } from "@t3tools/contracts/githubRuns";
import { parseGitRemoteRepository } from "@t3tools/shared/git";
import type { WorkflowRunsApi } from "@t3tools/source-control-core/server/WorkflowRuns";
import * as Effect from "effect/Effect";

import * as GitHubRest from "./GitHubRest.ts";
import { gitHubApiHostForRemote } from "./gitHubRepositoryResolution.ts";
import {
  decodeJobs,
  decodeRepository,
  decodeRuns,
  failureExcerpt,
  toJob,
  toRun,
} from "./gitHubWorkflowRunsJson.ts";

const LOG_MAX_BYTES = 16 * 1024 * 1024;
const PULL_REQUEST_RUNS = 30;
const OTHER_RUNS = 60;
const MAX_REMEMBERED = 128;
/** Read on their own when pull request runs may have pushed them off the first page. */
const OTHER_EVENTS = ["push", "schedule", "workflow_dispatch", "release"];

interface Remembered {
  readonly etag: string;
  readonly value: unknown;
}

export const make = Effect.gen(function* () {
  const api = yield* GitHubRest.GitHubRest;
  // Decoded values, not bodies: a page of runs is over a megabyte of JSON.
  const remembered = new Map<string, Remembered>();

  const locate = Effect.fnUntraced(function* (operation: string, remoteUrl: string) {
    const host = gitHubApiHostForRemote(remoteUrl);
    const repository = parseGitRemoteRepository(remoteUrl)?.path;
    if (host === null || repository === undefined || repository.split("/").length !== 2) {
      return yield* new GithubRunsError({
        operation,
        detail: "This remote is not a GitHub repository.",
      });
    }
    return { host, repository };
  });

  /** Runs `use` as the account Settings choose for the repository, with its errors translated. */
  const inRepository = <A, E extends { readonly message: string }, R>(
    operation: string,
    remoteUrl: string,
    use: (at: { readonly host: string; readonly root: string }) => Effect.Effect<A, E, R>,
  ) =>
    locate(operation, remoteUrl).pipe(
      Effect.flatMap(({ host, repository }) =>
        api
          .withRepositoryAccount(
            { host, repository },
            use({ host, root: `repos/${repository.split("/").map(encodeURIComponent).join("/")}` }),
          )
          .pipe(
            Effect.mapError((cause) => new GithubRunsError({ operation, detail: cause.message })),
          ),
      ),
    );

  /** A 304 spends no quota, so polling an idle repository is free. */
  const revalidated = Effect.fnUntraced(function* <A, E>(
    host: string,
    path: string,
    decode: (
      body: string,
      headers: GitHubRest.GitHubRestResponse["headers"],
    ) => Effect.Effect<A, E>,
  ) {
    const key = `${host}\0${path}`;
    const known = remembered.get(key);
    const response = yield* api.rest({
      host,
      operation: "listWorkflowRuns",
      path,
      ...(known === undefined ? {} : { ifNoneMatch: known.etag }),
    });
    if (response.status === 304 && known !== undefined) return known.value as A;
    const value = yield* decode(response.body, response.headers);
    const etag = response.headers["etag"]?.trim();
    remembered.delete(key);
    if (etag) remembered.set(key, { etag, value });
    if (remembered.size > MAX_REMEMBERED) remembered.delete(remembered.keys().next().value!);
    return value;
  });

  return {
    list: Effect.fn("GitHubWorkflowRuns.list")(({ remoteUrl }) =>
      inRepository("list", remoteUrl, ({ host, root }) =>
        Effect.gen(function* () {
          const page = (query: string) =>
            revalidated(host, `${root}/actions/runs?${query}`, (body, headers) =>
              decodeRuns(body).pipe(
                Effect.map(({ workflow_runs }) => ({
                  runs: workflow_runs,
                  more: /rel="next"/.test(headers["link"] ?? ""),
                })),
              ),
            );
          const [repository, first] = yield* Effect.all(
            [revalidated(host, root, decodeRepository), page("per_page=100")],
            { concurrency: 2 },
          );
          const others = first.more
            ? yield* Effect.forEach(OTHER_EVENTS, (event) => page(`event=${event}&per_page=30`), {
                concurrency: 4,
              })
            : [];
          const byId = new Map(
            [first, ...others]
              .flatMap(({ runs }) => runs)
              .map((run) => [run.id, toRun(run, repository.default_branch)]),
          );
          const newest = [...byId.values()].toSorted((a, b) => b.id - a.id);
          const kept = new Set([
            ...newest.filter((run) => run.onPullRequest).slice(0, PULL_REQUEST_RUNS),
            ...newest.filter((run) => !run.onPullRequest).slice(0, OTHER_RUNS),
          ]);
          return {
            repository: {
              name: repository.full_name,
              url: repository.html_url,
              defaultBranch: repository.default_branch,
            },
            runs: newest.filter((run) => kept.has(run)),
          };
        }),
      ),
    ),

    jobs: Effect.fn("GitHubWorkflowRuns.jobs")(({ remoteUrl, runId, attempt }) =>
      inRepository("jobs", remoteUrl, ({ host, root }) =>
        api
          .rest({
            host,
            operation: "listWorkflowRunJobs",
            path: `${root}/actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100`,
            allowReserve: true,
          })
          .pipe(
            Effect.flatMap((response) => decodeJobs(response.body)),
            Effect.map(({ jobs }) => jobs.map(toJob)),
          ),
      ),
    ),

    jobLogExcerpt: Effect.fn("GitHubWorkflowRuns.jobLogExcerpt")(({ remoteUrl, jobId }) =>
      inRepository("jobLog", remoteUrl, ({ host, root }) =>
        api
          .rest({
            host,
            operation: "readWorkflowJobLog",
            path: `${root}/actions/jobs/${jobId}/logs`,
            maxResponseBytes: LOG_MAX_BYTES,
            timeout: "60 seconds",
            allowReserve: true,
          })
          .pipe(
            Effect.map((response) => failureExcerpt(response.body)),
            // The job never started, or its log expired.
            Effect.catchTags({ GitHubApiNotFoundError: () => Effect.succeed(null) }),
          ),
      ),
    ),

    rerun: Effect.fn("GitHubWorkflowRuns.rerun")(({ remoteUrl, runId, failedOnly }) =>
      inRepository("rerun", remoteUrl, ({ host, root }) =>
        api
          .rest({
            host,
            operation: "rerunWorkflow",
            method: "POST",
            path: `${root}/actions/runs/${runId}/${failedOnly ? "rerun-failed-jobs" : "rerun"}`,
            allowReserve: true,
          })
          .pipe(Effect.asVoid),
      ),
    ),
  } satisfies WorkflowRunsApi;
});
