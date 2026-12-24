import type { GithubRun } from "@t3tools/contracts/githubRuns";
import { describe, expect, it } from "vite-plus/test";

import { groupRuns, notableRuns } from "./githubRuns.logic";

const NOW = Date.parse("2026-12-22T20:00:00Z");

const run = (id: number, patch: Partial<GithubRun>): GithubRun => ({
  id,
  workflowId: 1,
  workflowName: "Deploy",
  title: "",
  number: id,
  attempt: 1,
  event: "push",
  branch: "main",
  sha: "abc",
  status: "success",
  startedAt: "2026-12-22T19:00:00Z",
  completedAt: "2026-12-22T19:05:00Z",
  url: "",
  onPullRequest: false,
  ...patch,
});

const ids = (runs: ReadonlyArray<GithubRun>) => runs.map(({ id }) => id);

describe("GitHub runs", () => {
  it("keeps a workflow's failure on the default branch over newer runs that say nothing of it", () => {
    const groups = groupRuns(
      [
        run(9, { status: "running", completedAt: null }),
        run(8, { status: "cancelled" }),
        run(7, { branch: "feat" }),
        run(6, { status: "failure" }),
        run(5, {}),
        // Tag builds never run on the default branch.
        run(4, { workflowId: 2, branch: "v2" }),
        run(3, { workflowId: 2, branch: "v1", status: "failure" }),
      ],
      "main",
    );
    expect(ids(groups.active)).toEqual([9]);
    expect(ids(groups.latest)).toEqual([6, 4]);
    expect(ids(groups.earlier)).toEqual([8, 7, 5, 3]);
  });

  it("notes recent failures and active runs that no pull request shows", () => {
    const state = {
      supported: true,
      repository: { name: "o/r", url: "", defaultBranch: "main" },
      error: null,
      runs: [
        run(5, { status: "waiting", completedAt: null }),
        run(4, { status: "failure" }),
        run(3, { workflowId: 2, status: "failure", onPullRequest: true }),
        run(2, { workflowId: 3 }),
        run(1, { workflowId: 4, status: "failure", startedAt: "2026-10-01T00:00:00Z" }),
      ],
    };
    expect(ids(notableRuns(state, NOW))).toEqual([4, 5]);
  });
});
