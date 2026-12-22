import { describe, expect, it } from "@effect/vitest";

import { failureExcerpt, toRun } from "./gitHubWorkflowRunsJson.ts";

const run = (patch: Partial<Parameters<typeof toRun>[0]>): Parameters<typeof toRun>[0] => ({
  id: 1,
  workflow_id: 2,
  run_number: 3,
  event: "push",
  head_branch: "main",
  head_sha: "a".repeat(40),
  status: "completed",
  conclusion: "success",
  created_at: "2026-12-22T20:00:00Z",
  updated_at: "2026-12-22T20:05:00Z",
  html_url: "https://github.com/o/r/actions/runs/1",
  pull_requests: [],
  ...patch,
});

describe("GitHub workflow runs", () => {
  it.each([
    [{ event: "pull_request" }, true],
    [{ event: "pull_request_target" }, true],
    [{ head_branch: "feat", pull_requests: [{}] }, true],
    [{ head_branch: "feat" }, false],
    // A release pull request opened from the default branch.
    [{ pull_requests: [{}] }, false],
    [{ event: "schedule" }, false],
  ])("tells whether a pull request already shows a run: %o", (patch, expected) => {
    expect(toRun(run(patch), "main").onPullRequest).toBe(expected);
  });

  it("ends a log's excerpt at its last error, before the clean-up steps", () => {
    const at = "2026-12-22T20:04:00.1234567Z ";
    const log = [
      `\uFEFF${at}##[group]Run make`,
      `${at}##[endgroup]`,
      `${at}\u001b[31mundefined symbol\u001b[0m`,
      `${at}##[error]Process completed with exit code 2.`,
      `${at}Post job cleanup.`,
      "",
    ].join("\r\n");
    expect(failureExcerpt(log)).toBe(
      ["Run make", "undefined symbol", "Error: Process completed with exit code 2."].join("\n"),
    );
  });
});
