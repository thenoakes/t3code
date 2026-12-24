// Fork: the Cleanup panel's repository scan, folder sizes and branch deletion.
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type * as Atom from "effect/reactivity/Atom";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { createEnvironmentRpcCommand, createEnvironmentRpcQueryAtomFamily } from "./runtime.ts";

export function createRepoCleanupEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    scan: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:repo-cleanup:scan",
      tag: WS_METHODS.repoCleanupScan,
    }),
    /** Each walk reads every file in a worktree, so a size is reused until the panel refreshes. */
    measure: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:repo-cleanup:measure",
      tag: WS_METHODS.repoCleanupMeasure,
      staleTimeMs: 10 * 60_000,
    }),
    deleteBranch: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:repo-cleanup:delete-branch",
      tag: WS_METHODS.repoCleanupDeleteBranch,
    }),
  };
}
