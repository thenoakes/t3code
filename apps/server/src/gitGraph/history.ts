// Fork: the Git graph's history pages, commit details and message search.
import * as Effect from "effect/Effect";

import type { GitGraphScope } from "@t3tools/contracts/gitGraph";

import type { GitGraph } from "./GitGraph.ts";
import {
  DETAILS_FIELDS,
  LOG_FIELDS,
  parseBranchWorktrees,
  parseCommitDetails,
  parseLog,
  withWorktrees,
} from "./parse.ts";
import { LARGE_OUTPUT_BYTES, type Runner, stdoutLines } from "./runner.ts";

const DETAILS_MAX_OUTPUT_BYTES = 1024 * 1024;
const SEARCH_LIMIT = 1000;

// Tags are labels here, not tips that start lines of their own.
const scopeRevisions = (scope: GitGraphScope) =>
  scope === "all" ? ["--branches", "--remotes", "HEAD"] : ["HEAD"];

// Only branches, remotes, tags and HEAD label a commit; checkpoint refs and remote HEADs do not.
const DECORATE_ARGS = [
  "--decorate=full",
  "--decorate-refs=HEAD",
  "--decorate-refs=refs/heads/",
  "--decorate-refs=refs/remotes/",
  "--decorate-refs=refs/tags/",
  "--decorate-refs-exclude=refs/remotes/*/HEAD",
];

export const makeHistory = ({
  fail,
  assertKnownWorkspace,
  run,
  hasHead,
}: Runner): Pick<GitGraph["Service"], "log" | "commitDetails" | "search"> => {
  const log: GitGraph["Service"]["log"] = Effect.fn("GitGraph.log")(function* (input) {
    yield* assertKnownWorkspace("log", input.cwd);
    if (!(yield* hasHead("log", input.cwd))) return { commits: [], hasMore: false };
    const logArgs = [
      "log",
      "--topo-order",
      "-z",
      "--no-color",
      "--no-notes",
      "--no-show-signature",
      ...DECORATE_ARGS,
      `--format=${LOG_FIELDS.join("%x00")}`,
      `--skip=${input.skip}`,
      `--max-count=${input.limit + 1}`,
      ...scopeRevisions(input.scope),
      "--",
    ];
    // The current checkout's branch is the `head` ref, so a branch's worktree is always another one.
    const [result, branchWorktrees] = yield* Effect.all(
      [
        run("log", input.cwd, logArgs, LARGE_OUTPUT_BYTES),
        run(
          "log",
          input.cwd,
          ["for-each-ref", "--format=%(refname)%00%(worktreepath)", "refs/heads/"],
          LARGE_OUTPUT_BYTES,
        ).pipe(
          Effect.map((worktrees) =>
            worktrees.exitCode === 0 && !worktrees.stdoutTruncated
              ? parseBranchWorktrees(worktrees.stdout)
              : new Map<string, string>(),
          ),
          Effect.orElseSucceed(() => new Map<string, string>()),
        ),
      ],
      { concurrency: "unbounded" },
    );
    if (result.exitCode !== 0) {
      return yield* fail("log", input.cwd, result.stderr.trim() || "git log failed.");
    }
    if (result.stdoutTruncated) {
      return yield* fail("log", input.cwd, "The history page was too large to read.");
    }
    const commits = withWorktrees(parseLog(result.stdout), branchWorktrees);
    return { commits: commits.slice(0, input.limit), hasMore: commits.length > input.limit };
  });

  const commitDetails: GitGraph["Service"]["commitDetails"] = Effect.fn("GitGraph.commitDetails")(
    function* (input) {
      yield* assertKnownWorkspace("commitDetails", input.cwd);
      const result = yield* run(
        "commitDetails",
        input.cwd,
        [
          "show",
          "-s",
          "--no-color",
          "--no-notes",
          "--no-show-signature",
          `--format=${DETAILS_FIELDS.join("%x00")}`,
          `${input.hash}^{commit}`,
          "--",
        ],
        DETAILS_MAX_OUTPUT_BYTES,
      );
      if (result.exitCode !== 0) {
        return yield* fail("commitDetails", input.cwd, result.stderr.trim() || "Commit not found.");
      }
      if (result.stdoutTruncated) {
        return yield* fail("commitDetails", input.cwd, "The commit message was too large to read.");
      }
      const details = parseCommitDetails(result.stdout);
      if (!details) return yield* fail("commitDetails", input.cwd, "Unexpected git output.");
      return details;
    },
  );

  const search: GitGraph["Service"]["search"] = Effect.fn("GitGraph.search")(function* (input) {
    yield* assertKnownWorkspace("search", input.cwd);
    if (!(yield* hasHead("search", input.cwd))) return { hashes: [], truncated: false };
    const result = yield* run(
      "search",
      input.cwd,
      [
        "log",
        "--topo-order",
        "--no-color",
        "--format=%H",
        "--regexp-ignore-case",
        "--fixed-strings",
        `--grep=${input.query}`,
        `--max-count=${SEARCH_LIMIT + 1}`,
        ...scopeRevisions(input.scope),
        "--",
      ],
      DETAILS_MAX_OUTPUT_BYTES,
    );
    if (result.exitCode !== 0) {
      return yield* fail("search", input.cwd, result.stderr.trim() || "git log failed.");
    }
    const hashes = stdoutLines(result.stdout);
    return { hashes: hashes.slice(0, SEARCH_LIMIT), truncated: hashes.length > SEARCH_LIMIT };
  });

  return { log, commitDetails, search };
};
