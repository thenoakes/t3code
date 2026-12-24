// Fork: GitHub's Actions answers as the GitHub tab shows them.
import { PositiveInt } from "@t3tools/contracts/baseSchemas";
import type { GithubRun, GithubRunJob, GithubRunStatus } from "@t3tools/contracts/githubRuns";
import * as Schema from "effect/Schema";

const NullableString = Schema.NullOr(Schema.String);

const Run = Schema.Struct({
  id: PositiveInt,
  workflow_id: PositiveInt,
  name: Schema.optional(NullableString),
  display_title: Schema.optional(NullableString),
  run_number: PositiveInt,
  run_attempt: Schema.optional(PositiveInt),
  event: Schema.String,
  head_branch: Schema.optional(NullableString),
  head_sha: Schema.String,
  status: Schema.optional(NullableString),
  conclusion: Schema.optional(NullableString),
  created_at: Schema.String,
  run_started_at: Schema.optional(NullableString),
  updated_at: Schema.String,
  html_url: Schema.String,
  pull_requests: Schema.optional(Schema.NullOr(Schema.Array(Schema.Unknown))),
});
export const decodeRuns = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Struct({ workflow_runs: Schema.Array(Run) })),
);

const Job = Schema.Struct({
  id: PositiveInt,
  name: Schema.String,
  status: Schema.optional(NullableString),
  conclusion: Schema.optional(NullableString),
  started_at: Schema.optional(NullableString),
  completed_at: Schema.optional(NullableString),
  html_url: Schema.optional(NullableString),
  steps: Schema.optional(
    Schema.Array(
      Schema.Struct({ name: Schema.String, conclusion: Schema.optional(NullableString) }),
    ),
  ),
});
export const decodeJobs = Schema.decodeEffect(
  Schema.fromJsonString(Schema.Struct({ jobs: Schema.Array(Job) })),
);

export const decodeRepository = Schema.decodeEffect(
  Schema.fromJsonString(
    Schema.Struct({
      full_name: Schema.String,
      html_url: Schema.String,
      default_branch: Schema.String,
    }),
  ),
);

const FAILED = new Set(["failure", "timed_out", "startup_failure"]);

export function runStatus(
  status: string | null | undefined,
  conclusion: string | null | undefined,
): GithubRunStatus {
  if (status !== "completed") {
    if (status === "in_progress") return "running";
    return status === "waiting" || status === "action_required" ? "waiting" : "queued";
  }
  if (conclusion && FAILED.has(conclusion)) return "failure";
  if (conclusion === "action_required") return "waiting";
  if (conclusion === "success" || conclusion === "cancelled" || conclusion === "skipped")
    return conclusion;
  return "neutral";
}

export function toRun(raw: typeof Run.Type, defaultBranch: string): GithubRun {
  const branch = raw.head_branch ?? null;
  return {
    id: raw.id,
    workflowId: raw.workflow_id,
    workflowName: raw.name || `#${raw.workflow_id}`,
    title: raw.display_title ?? "",
    number: raw.run_number,
    attempt: raw.run_attempt ?? 1,
    event: raw.event,
    branch,
    sha: raw.head_sha,
    status: runStatus(raw.status, raw.conclusion),
    startedAt: raw.run_started_at ?? raw.created_at,
    completedAt: raw.status === "completed" ? raw.updated_at : null,
    url: raw.html_url,
    // GitHub links a run to any open pull request from its branch. One from the default branch,
    // such as a release pull request, must not hide that branch's own runs.
    onPullRequest:
      raw.event.startsWith("pull_request") ||
      raw.event === "merge_group" ||
      (branch !== defaultBranch && (raw.pull_requests?.length ?? 0) > 0),
  };
}

export function toJob(raw: typeof Job.Type): GithubRunJob {
  return {
    id: raw.id,
    name: raw.name,
    status: runStatus(raw.status, raw.conclusion),
    startedAt: raw.started_at ?? null,
    completedAt: raw.completed_at ?? null,
    url: raw.html_url ?? null,
    failedStep: raw.steps?.find((step) => FAILED.has(step.conclusion ?? ""))?.name ?? null,
  };
}

const EXCERPT_LINES = 60;
const EXCERPT_LINE_LENGTH = 500;
const ERROR_MARK = "##[error]";
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;
const TIMESTAMP = /^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/;

/**
 * The lines leading up to a job log's last error. The end of the log is no use: clean-up steps
 * run after the failure and print there.
 */
export function failureExcerpt(log: string): string {
  const lines = log
    .trimEnd()
    .split(/\r?\n/)
    .map((line) => line.replace(TIMESTAMP, "").replace(ANSI, ""))
    .filter((line) => !line.startsWith("##[endgroup]"));
  const lastError = lines.findLastIndex((line) => line.startsWith(ERROR_MARK));
  const end = lastError === -1 ? lines.length : lastError + 1;
  return lines
    .slice(Math.max(0, end - EXCERPT_LINES), end)
    .map((line) =>
      line
        .replace(ERROR_MARK, "Error: ")
        .replace(/^##\[\w+\]/, "")
        .slice(0, EXCERPT_LINE_LENGTH),
    )
    .join("\n");
}
