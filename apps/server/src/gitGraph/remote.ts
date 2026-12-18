// Fork: the Git graph's fetch and push.
import * as Effect from "effect/Effect";

import type { GitGraph } from "./GitGraph.ts";
import { type Runner, SMALL_OUTPUT_BYTES, stdoutLines } from "./runner.ts";

const FETCH_TIMEOUT_MS = 120_000;

export const makeRemote = ({
  fail,
  assertKnownWorkspace,
  run,
  runRemote,
}: Runner): Pick<GitGraph["Service"], "fetch" | "pushPreview" | "push"> => {
  const fetch: GitGraph["Service"]["fetch"] = Effect.fn("GitGraph.fetch")(function* (input) {
    yield* assertKnownWorkspace("fetch", input.cwd);
    yield* runRemote(
      "fetch",
      input.cwd,
      ["fetch", "--all", "--prune", "--quiet"],
      FETCH_TIMEOUT_MS,
    );
  });

  /** The branch's upstream remote and branch, or null; fails when the branch does not exist. */
  const readUpstream = Effect.fn("GitGraph.readUpstream")(function* (
    operation: string,
    cwd: string,
    branch: string,
  ) {
    const result = yield* run(
      operation,
      cwd,
      [
        "for-each-ref",
        "--format=%(refname)%00%(upstream:remotename)%00%(upstream:remoteref)",
        `refs/heads/${branch}`,
      ],
      SMALL_OUTPUT_BYTES,
    );
    const line = stdoutLines(result.stdout).find((entry) =>
      entry.startsWith(`refs/heads/${branch}\0`),
    );
    if (result.exitCode !== 0 || line === undefined) {
      return yield* fail(operation, cwd, `There is no local branch named ${branch}.`);
    }
    const [, remote = "", remoteRef = ""] = line.split("\0");
    return remote !== "" && remoteRef.startsWith("refs/heads/")
      ? { remote, branch: remoteRef.slice("refs/heads/".length) }
      : null;
  });

  const pushPreview: GitGraph["Service"]["pushPreview"] = Effect.fn("GitGraph.pushPreview")(
    function* (input) {
      yield* assertKnownWorkspace("pushPreview", input.cwd);
      const [remotesResult, upstream] = yield* Effect.all(
        [
          run("pushPreview", input.cwd, ["remote"], SMALL_OUTPUT_BYTES),
          readUpstream("pushPreview", input.cwd, input.branch),
        ],
        { concurrency: "unbounded" },
      );
      const remotes = stdoutLines(remotesResult.stdout);
      if (input.remote !== undefined && !remotes.includes(input.remote)) {
        return yield* fail("pushPreview", input.cwd, `There is no remote named ${input.remote}.`);
      }
      const remote =
        input.remote ??
        upstream?.remote ??
        (remotes.includes("origin") ? "origin" : (remotes[0] ?? null));
      const isUpstream = upstream !== null && remote === upstream.remote;
      const remoteBranch = isUpstream ? upstream.branch : input.branch;
      const empty = { remotes, remote, remoteBranch, isUpstream, remoteExists: false };
      if (remote === null) return { ...empty, ahead: 0, behind: 0 };
      const counts = yield* run(
        "pushPreview",
        input.cwd,
        [
          "rev-list",
          "--left-right",
          "--count",
          `refs/heads/${input.branch}...refs/remotes/${remote}/${remoteBranch}`,
          "--",
        ],
        SMALL_OUTPUT_BYTES,
      );
      const [ahead, behind] = counts.stdout.trim().split(/\s+/).map(Number);
      // A missing remote-tracking branch fails the range: the branch is new on that remote.
      if (counts.exitCode !== 0 || !Number.isInteger(ahead) || !Number.isInteger(behind)) {
        return { ...empty, ahead: 0, behind: 0 };
      }
      return { ...empty, remoteExists: true, ahead: ahead!, behind: behind! };
    },
  );

  const push: GitGraph["Service"]["push"] = Effect.fn("GitGraph.push")(function* (input) {
    yield* assertKnownWorkspace("push", input.cwd);
    const upstream = yield* readUpstream("push", input.cwd, input.branch);
    yield* runRemote(
      "push",
      input.cwd,
      [
        "push",
        // Without a value the lease is the remote-tracking branch, as of the last fetch.
        ...(input.forceWithLease ? ["--force-with-lease"] : []),
        ...(upstream === null ? ["--set-upstream"] : []),
        "--",
        input.remote,
        `refs/heads/${input.branch}:refs/heads/${input.remoteBranch}`,
      ],
      // Push hooks such as test runs may take as long as they need.
      null,
    );
  });

  return { fetch, pushPreview, push };
};
