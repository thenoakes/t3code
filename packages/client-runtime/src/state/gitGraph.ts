// Fork: the Git graph panel's history queries, fetch, push, stashes and its uncommitted changes.
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type * as Atom from "effect/reactivity/Atom";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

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
    /** One commit's details, read once for a menu action. */
    commitDetailsOnce: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:git-graph:commit-details",
      tag: WS_METHODS.gitGraphCommitDetails,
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
    createRef: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:git-graph:create-ref",
      tag: WS_METHODS.gitGraphCreateRef,
    }),
    renameBranch: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:git-graph:rename-branch",
      tag: WS_METHODS.gitGraphRenameBranch,
    }),
    deleteRef: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:git-graph:delete-ref",
      tag: WS_METHODS.gitGraphDeleteRef,
    }),
    resetPreview: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:git-graph:reset-preview",
      tag: WS_METHODS.gitGraphResetPreview,
    }),
    reset: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:git-graph:reset",
      tag: WS_METHODS.gitGraphReset,
    }),
    stashes: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:git-graph:stashes",
      tag: WS_METHODS.gitGraphStashes,
    }),
    applyStash: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:git-graph:apply-stash",
      tag: WS_METHODS.gitGraphApplyStash,
    }),
    stashToWorktree: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:git-graph:stash-to-worktree",
      tag: WS_METHODS.gitGraphStashToWorktree,
    }),
    dropStash: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:git-graph:drop-stash",
      tag: WS_METHODS.gitGraphDropStash,
    }),
    restoreStash: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:git-graph:restore-stash",
      tag: WS_METHODS.gitGraphRestoreStash,
    }),
    /** A stamp of the repository's refs, new whenever they move; watched while the panel is open. */
    refsStamp: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:git-graph:refs-stamp",
      tag: WS_METHODS.gitGraphWatchRefs,
      idleTtlMs: 0,
    }),
  };
}
