// Fork: the Git graph panel's history queries, fetch, push, and its uncommitted changes.
import { WS_METHODS } from "@t3tools/contracts";
import type { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { createEnvironmentRpcCommand, createEnvironmentRpcQueryAtomFamily } from "./runtime.ts";

export function createGitGraphEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    /** The first page, reloaded when the panel opens, changes scope or refreshes. */
    log: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:git-graph:log",
      tag: WS_METHODS.gitGraphLog,
    }),
    /** Later pages, which the panel appends as it scrolls. */
    logPage: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:git-graph:log-page",
      tag: WS_METHODS.gitGraphLog,
    }),
    commitDetails: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:git-graph:commit-details",
      tag: WS_METHODS.gitGraphCommitDetails,
      // A commit never changes.
      staleTimeMs: Number.POSITIVE_INFINITY,
    }),
    search: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:git-graph:search",
      tag: WS_METHODS.gitGraphSearch,
    }),
    pushPreview: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:git-graph:push-preview",
      tag: WS_METHODS.gitGraphPushPreview,
    }),
    fetch: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:git-graph:fetch",
      tag: WS_METHODS.gitGraphFetch,
    }),
    push: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:git-graph:push",
      tag: WS_METHODS.gitGraphPush,
    }),
    workingChanges: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:git-graph:working-changes",
      tag: WS_METHODS.gitGraphWorkingChanges,
    }),
    commitChanges: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:git-graph:commit-changes",
      tag: WS_METHODS.gitGraphCommitChanges,
    }),
    stashChanges: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:git-graph:stash-changes",
      tag: WS_METHODS.gitGraphStashChanges,
    }),
  };
}
