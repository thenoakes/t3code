// Fork: the Git graph panel's history of a thread's checkout, with fetch, push, search and its
// uncommitted changes. Each area lives in its own file; this one assembles the service.
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as Stream from "effect/Stream";

import type {
  GitGraphChangesResult,
  GitGraphCommitChangesInput,
  GitGraphCommitDetails,
  GitGraphCommitDetailsInput,
  GitGraphCreateRefInput,
  GitGraphDeleteRefInput,
  GitGraphDeleteRefResult,
  GitGraphRenameBranchInput,
  GitGraphResetInput,
  GitGraphResetPreview,
  GitGraphResetPreviewInput,
  GitGraphError,
  GitGraphFetchInput,
  GitGraphLogInput,
  GitGraphLogResult,
  GitGraphPushInput,
  GitGraphPushPreview,
  GitGraphPushPreviewInput,
  GitGraphSearchInput,
  GitGraphSearchResult,
  GitGraphStashChangesInput,
  GitGraphWatchRefsInput,
  GitGraphWorkingChanges,
  GitGraphWorkingChangesInput,
  GitGraphStashesInput,
  GitGraphStashesResult,
  GitGraphApplyStashInput,
  GitGraphApplyStashResult,
  GitGraphStashToWorktreeInput,
  GitGraphStashToWorktreeResult,
  GitGraphDropStashInput,
  GitGraphDropStashResult,
  GitGraphRestoreStashInput,
} from "@t3tools/contracts/gitGraph";

import * as GitManager from "../git/GitManager.ts";
import { makeChanges } from "./changes.ts";
import { makeHistory } from "./history.ts";
import { makeRefs } from "./refs.ts";
import { makeRemote } from "./remote.ts";
import { makeRunner } from "./runner.ts";
import { makeStash } from "./stash.ts";
import { makeWatch } from "./watch.ts";

/**
 * Writes messages for uncommitted changes, announces that they changed and makes worktrees as
 * threads do; GitManager's in production.
 */
export class GitGraphWriter extends Context.Service<
  GitGraphWriter,
  {
    readonly generateChangesMessage: GitManager.GitManager["Service"]["generateChangesMessage"];
    readonly invalidateStatus: (cwd: string) => Effect.Effect<void>;
    readonly createWorktree: GitManager.GitManager["Service"]["createWorktree"];
  }
>()("t3/gitGraph/GitGraph/GitGraphWriter") {}

export const layerWriter = Layer.effect(
  GitGraphWriter,
  Effect.map(GitManager.GitManager, (gitManager) =>
    GitGraphWriter.of({
      generateChangesMessage: gitManager.generateChangesMessage,
      invalidateStatus: gitManager.invalidateStatus,
      createWorktree: gitManager.createWorktree,
    }),
  ),
);

export class GitGraph extends Context.Service<
  GitGraph,
  {
    readonly log: (input: GitGraphLogInput) => Effect.Effect<GitGraphLogResult, GitGraphError>;
    readonly commitDetails: (
      input: GitGraphCommitDetailsInput,
    ) => Effect.Effect<GitGraphCommitDetails, GitGraphError>;
    readonly search: (
      input: GitGraphSearchInput,
    ) => Effect.Effect<GitGraphSearchResult, GitGraphError>;
    readonly fetch: (input: GitGraphFetchInput) => Effect.Effect<void, GitGraphError>;
    readonly pushPreview: (
      input: GitGraphPushPreviewInput,
    ) => Effect.Effect<GitGraphPushPreview, GitGraphError>;
    readonly push: (input: GitGraphPushInput) => Effect.Effect<void, GitGraphError>;
    readonly workingChanges: (
      input: GitGraphWorkingChangesInput,
    ) => Effect.Effect<GitGraphWorkingChanges, GitGraphError>;
    /** Commits with a message the source control writer model writes from the changes. */
    readonly commitChanges: (
      input: GitGraphCommitChangesInput,
    ) => Effect.Effect<GitGraphChangesResult, GitGraphError>;
    /** Stashes every change, untracked files included, under a generated message. */
    readonly stashChanges: (
      input: GitGraphStashChangesInput,
    ) => Effect.Effect<GitGraphChangesResult, GitGraphError>;
    /** Makes a branch or lightweight tag at a commit without checking it out. */
    readonly createRef: (input: GitGraphCreateRefInput) => Effect.Effect<void, GitGraphError>;
    /** Renames a local branch, wherever it is checked out. */
    readonly renameBranch: (input: GitGraphRenameBranchInput) => Effect.Effect<void, GitGraphError>;
    /** Deletes a local branch or tag, keeping one that alone reaches commits unless forced. */
    readonly deleteRef: (
      input: GitGraphDeleteRefInput,
    ) => Effect.Effect<GitGraphDeleteRefResult, GitGraphError>;
    /** What resetting the checkout to a commit would leave behind. */
    readonly resetPreview: (
      input: GitGraphResetPreviewInput,
    ) => Effect.Effect<GitGraphResetPreview, GitGraphError>;
    /** Resets the checkout's branch, or detached HEAD, to a commit. */
    readonly reset: (input: GitGraphResetInput) => Effect.Effect<void, GitGraphError>;
    readonly stashes: (
      input: GitGraphStashesInput,
    ) => Effect.Effect<GitGraphStashesResult, GitGraphError>;
    /** Applies a stash, or pops it with `drop`, unless uncommitted changes touch its files. */
    readonly applyStash: (
      input: GitGraphApplyStashInput,
    ) => Effect.Effect<GitGraphApplyStashResult, GitGraphError>;
    /** Applies a stash in a new worktree on a new branch at its base; the stash is kept. */
    readonly stashToWorktree: (
      input: GitGraphStashToWorktreeInput,
    ) => Effect.Effect<GitGraphStashToWorktreeResult, GitGraphError>;
    readonly dropStash: (
      input: GitGraphDropStashInput,
    ) => Effect.Effect<GitGraphDropStashResult, GitGraphError>;
    /** Lists a dropped stash's commit again. */
    readonly restoreStash: (input: GitGraphRestoreStashInput) => Effect.Effect<void, GitGraphError>;
    /** A stamp of the refs the graph draws, then each new one as they move. */
    readonly watchRefs: (input: GitGraphWatchRefsInput) => Stream.Stream<string, GitGraphError>;
  }
>()("t3/gitGraph/GitGraph") {}

const make = Effect.gen(function* () {
  const runner = yield* makeRunner;
  const writer = yield* GitGraphWriter;
  return GitGraph.of({
    ...makeHistory(runner),
    ...makeRemote(runner),
    ...makeChanges(runner, writer),
    ...makeRefs(runner),
    ...makeStash(runner, writer),
    ...makeWatch(runner),
  });
});

export const layer = Layer.effect(GitGraph, make);
