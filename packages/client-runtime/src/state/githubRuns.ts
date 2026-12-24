// Fork: the GitHub tab's Actions runs, their jobs and logs, and re-running them.
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type * as Atom from "effect/reactivity/Atom";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

export function createGithubRunsEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    /** The server polls GitHub while this is subscribed, so it ends soon after its last reader. */
    state: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:github-runs:state",
      tag: WS_METHODS.githubRunsSubscribe,
      idleTtlMs: 10_000,
    }),
    refresh: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:github-runs:refresh",
      tag: WS_METHODS.githubRunsRefresh,
    }),
    jobs: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:github-runs:jobs",
      tag: WS_METHODS.githubRunsJobs,
      refreshIntervalMs: 10_000,
      isFinal: ({ jobs }) => jobs.length > 0 && jobs.every((job) => job.completedAt !== null),
    }),
    jobLog: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:github-runs:job-log",
      tag: WS_METHODS.githubRunsJobLog,
      // Read only for finished jobs, whose logs never change.
      staleTimeMs: Number.POSITIVE_INFINITY,
    }),
    rerun: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:github-runs:rerun",
      tag: WS_METHODS.githubRunsRerun,
    }),
  };
}
