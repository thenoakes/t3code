// Fork: the Git graph panel's history of a thread's checkout, with fetch, push, search and its
// uncommitted changes.
import * as Rpc from "effect/rpc/Rpc";
import * as Schema from "effect/Schema";
import { NonBlankString, NonNegativeInt, ThreadId } from "./baseSchemas.ts";
import {
  AuthFilesystemReadScope,
  AuthSourceControlWriteScope,
  EnvironmentAuthorizationError,
} from "./auth.ts";
import type { NexusRpcPolicies } from "./forkRpcPolicy.ts";

export const GIT_GRAPH_MAX_LIMIT = 500;

export const GitGraphScope = Schema.Literals(["current", "all"]);
export type GitGraphScope = typeof GitGraphScope.Type;

export const GitGraphLogInput = Schema.Struct({
  cwd: NonBlankString,
  scope: GitGraphScope,
  skip: NonNegativeInt,
  limit: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: GIT_GRAPH_MAX_LIMIT })),
});
export type GitGraphLogInput = typeof GitGraphLogInput.Type;

export const GitGraphRefKind = Schema.Literals(["head", "branch", "remote", "tag"]);
export type GitGraphRefKind = typeof GitGraphRefKind.Type;

export const GitGraphRef = Schema.Struct({
  kind: GitGraphRefKind,
  /** Short name: `main`, `origin/main`, `v1.0`. */
  name: Schema.String,
  /** The other worktree a local branch is checked out in. */
  worktreePath: Schema.optionalKey(Schema.String),
});
export type GitGraphRef = typeof GitGraphRef.Type;

export const GitGraphCommit = Schema.Struct({
  hash: Schema.String,
  parents: Schema.Array(Schema.String),
  refs: Schema.Array(GitGraphRef),
  author: Schema.String,
  authorEmail: Schema.String,
  authoredAt: Schema.String,
  committer: Schema.String,
  committerEmail: Schema.String,
  committedAt: Schema.String,
  subject: Schema.String,
});
export type GitGraphCommit = typeof GitGraphCommit.Type;

export const GitGraphLogResult = Schema.Struct({
  commits: Schema.Array(GitGraphCommit),
  hasMore: Schema.Boolean,
});
export type GitGraphLogResult = typeof GitGraphLogResult.Type;

// An object id only, since it is passed to git as a revision.
export const GitGraphCommitHash = Schema.String.check(
  Schema.isPattern(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/),
);

export const GitGraphCommitDetailsInput = Schema.Struct({
  cwd: NonBlankString,
  hash: GitGraphCommitHash,
});
export type GitGraphCommitDetailsInput = typeof GitGraphCommitDetailsInput.Type;

export const GitGraphCommitDetails = Schema.Struct({
  hash: Schema.String,
  parents: Schema.Array(Schema.String),
  author: Schema.String,
  authorEmail: Schema.String,
  authoredAt: Schema.String,
  committer: Schema.String,
  committerEmail: Schema.String,
  committedAt: Schema.String,
  message: Schema.String,
});
export type GitGraphCommitDetails = typeof GitGraphCommitDetails.Type;

export const GitGraphSearchInput = Schema.Struct({
  cwd: NonBlankString,
  scope: GitGraphScope,
  query: NonBlankString.check(Schema.isMaxLength(200)),
});
export type GitGraphSearchInput = typeof GitGraphSearchInput.Type;

export const GitGraphSearchResult = Schema.Struct({
  /** Commits whose message contains the query, newest first in the graph's order. */
  hashes: Schema.Array(Schema.String),
  /** More commits match than were returned. */
  truncated: Schema.Boolean,
});
export type GitGraphSearchResult = typeof GitGraphSearchResult.Type;

export const GitGraphFetchInput = Schema.Struct({ cwd: NonBlankString });
export type GitGraphFetchInput = typeof GitGraphFetchInput.Type;

// Passed to git after `--` inside a refspec, so it cannot be an option or hold the `:` separator.
const GitGraphBranchName = NonBlankString.check(Schema.isPattern(/^[^-:\s][^:\s]*$/));

export const GitGraphPushPreviewInput = Schema.Struct({
  cwd: NonBlankString,
  branch: GitGraphBranchName,
  /** A remote to push to; omitted picks the branch's upstream remote, then `origin`. */
  remote: Schema.optionalKey(NonBlankString),
});
export type GitGraphPushPreviewInput = typeof GitGraphPushPreviewInput.Type;

export const GitGraphPushPreview = Schema.Struct({
  remotes: Schema.Array(Schema.String),
  /** Null when the repository has no remotes. */
  remote: Schema.NullOr(Schema.String),
  remoteBranch: Schema.String,
  /** The target is the branch's configured upstream. */
  isUpstream: Schema.Boolean,
  /** The remote-tracking branch exists locally, as of the last fetch. */
  remoteExists: Schema.Boolean,
  /** Commits the branch has that the remote-tracking branch does not. */
  ahead: NonNegativeInt,
  /** Commits the remote-tracking branch has that the branch does not; a plain push is rejected. */
  behind: NonNegativeInt,
});
export type GitGraphPushPreview = typeof GitGraphPushPreview.Type;

export const GitGraphPushInput = Schema.Struct({
  cwd: NonBlankString,
  branch: GitGraphBranchName,
  remote: NonBlankString,
  remoteBranch: GitGraphBranchName,
  forceWithLease: Schema.Boolean,
});
export type GitGraphPushInput = typeof GitGraphPushInput.Type;

export const GitGraphWorkingChangesInput = Schema.Struct({ cwd: NonBlankString });
export type GitGraphWorkingChangesInput = typeof GitGraphWorkingChangesInput.Type;

export const GitGraphCreateRefInput = Schema.Struct({
  cwd: NonBlankString,
  kind: Schema.Literals(["branch", "tag"]),
  name: NonBlankString,
  target: GitGraphCommitHash,
});
export type GitGraphCreateRefInput = typeof GitGraphCreateRefInput.Type;

export const GitGraphRenameBranchInput = Schema.Struct({
  cwd: NonBlankString,
  from: NonBlankString,
  to: NonBlankString,
});
export type GitGraphRenameBranchInput = typeof GitGraphRenameBranchInput.Type;

export const GitGraphDeleteRefInput = Schema.Struct({
  cwd: NonBlankString,
  kind: Schema.Literals(["branch", "tag"]),
  name: NonBlankString,
  /** Delete even when the ref is all that reaches some commits. */
  force: Schema.Boolean,
});
export type GitGraphDeleteRefInput = typeof GitGraphDeleteRefInput.Type;

export const GitGraphDeleteRefResult = Schema.Struct({
  /** False when it was kept because `unreferenced` is not zero and `force` was off. */
  deleted: Schema.Boolean,
  /** The object the ref pointed at, to make it again with. */
  target: Schema.String,
  /** Commits no other branch, tag, remote branch or HEAD reaches. */
  unreferenced: NonNegativeInt,
});
export type GitGraphDeleteRefResult = typeof GitGraphDeleteRefResult.Type;

export const GitGraphResetMode = Schema.Literals(["soft", "mixed", "hard"]);
export type GitGraphResetMode = typeof GitGraphResetMode.Type;

export const GitGraphResetPreviewInput = Schema.Struct({
  cwd: NonBlankString,
  target: GitGraphCommitHash,
});
export type GitGraphResetPreviewInput = typeof GitGraphResetPreviewInput.Type;

/** What resetting the checkout to a commit would leave behind. */
export const GitGraphResetPreview = Schema.Struct({
  head: Schema.String,
  /** Null when HEAD is detached. */
  branch: Schema.NullOr(Schema.String),
  /** Commits on HEAD that the target does not contain. */
  leftBehind: NonNegativeInt,
  /** Of those, how many no other branch, tag or remote branch contains. */
  unreferenced: NonNegativeInt,
  /** Of those, how many the branch's upstream already has, so a push would need force. */
  pushed: NonNegativeInt,
  /** Tracked files with uncommitted changes, which a hard reset discards. */
  changedFiles: NonNegativeInt,
});
export type GitGraphResetPreview = typeof GitGraphResetPreview.Type;

export const GitGraphResetInput = Schema.Struct({
  cwd: NonBlankString,
  target: GitGraphCommitHash,
  mode: GitGraphResetMode,
  /** HEAD as the preview saw it; the reset is refused if it has moved since. */
  expectedHead: GitGraphCommitHash,
});
export type GitGraphResetInput = typeof GitGraphResetInput.Type;

export const GitGraphWatchRefsInput = Schema.Struct({ cwd: NonBlankString });
export type GitGraphWatchRefsInput = typeof GitGraphWatchRefsInput.Type;

/** File counts from `git status`; a file can be both staged and unstaged. */
export const GitGraphWorkingChanges = Schema.Struct({
  staged: NonNegativeInt,
  /** Tracked files changed since they were staged, including unresolved conflicts. */
  unstaged: NonNegativeInt,
  untracked: NonNegativeInt,
});
export type GitGraphWorkingChanges = typeof GitGraphWorkingChanges.Type;

export const GitGraphCommitChangesInput = Schema.Struct({
  cwd: NonBlankString,
  /** "staged" commits the index as it is; "all" stages every change first, untracked included. */
  scope: Schema.Literals(["staged", "all"]),
  /** The thread whose project settings pick the model that writes the message. */
  threadId: Schema.optionalKey(ThreadId),
});
export type GitGraphCommitChangesInput = typeof GitGraphCommitChangesInput.Type;

export const GitGraphStashChangesInput = Schema.Struct({
  cwd: NonBlankString,
  threadId: Schema.optionalKey(ThreadId),
});
export type GitGraphStashChangesInput = typeof GitGraphStashChangesInput.Type;

export const GitGraphChangesResult = Schema.Struct({
  /** The generated commit subject, which is also the stash message. */
  subject: Schema.String,
});
export type GitGraphChangesResult = typeof GitGraphChangesResult.Type;

export const GitGraphStashesInput = Schema.Struct({ cwd: NonBlankString });
export type GitGraphStashesInput = typeof GitGraphStashesInput.Type;

export const GitGraphStash = Schema.Struct({
  hash: Schema.String,
  /** The commit HEAD was on when it was made. */
  base: Schema.String,
  /** The commit holding what was staged. */
  indexHash: Schema.String,
  /** The commit holding untracked files, when they were stashed. */
  untrackedHash: Schema.NullOr(Schema.String),
  /** The branch it was made on; null when HEAD was detached. */
  branch: Schema.NullOr(Schema.String),
  message: Schema.String,
  createdAt: Schema.String,
});
export type GitGraphStash = typeof GitGraphStash.Type;

export const GitGraphStashesResult = Schema.Struct({
  /** Newest first, as `git stash list` gives them. */
  stashes: Schema.Array(GitGraphStash),
});
export type GitGraphStashesResult = typeof GitGraphStashesResult.Type;

export const GitGraphApplyStashInput = Schema.Struct({
  cwd: NonBlankString,
  hash: GitGraphCommitHash,
  /** Drop the stash once it applies cleanly. */
  drop: Schema.Boolean,
});
export type GitGraphApplyStashInput = typeof GitGraphApplyStashInput.Type;

export const GitGraphApplyStashResult = Schema.Struct({
  /**
   * "clash": refused, since uncommitted changes touch `clashes`; nothing changed.
   * "conflicts": applied with conflict markers to resolve; the stash is kept.
   */
  outcome: Schema.Literals(["applied", "conflicts", "clash"]),
  clashes: Schema.Array(Schema.String),
});
export type GitGraphApplyStashResult = typeof GitGraphApplyStashResult.Type;

export const GitGraphStashToWorktreeInput = Schema.Struct({
  cwd: NonBlankString,
  hash: GitGraphCommitHash,
});
export type GitGraphStashToWorktreeInput = typeof GitGraphStashToWorktreeInput.Type;

export const GitGraphStashToWorktreeResult = Schema.Struct({
  worktreePath: Schema.String,
  branch: Schema.String,
});
export type GitGraphStashToWorktreeResult = typeof GitGraphStashToWorktreeResult.Type;

export const GitGraphDropStashInput = Schema.Struct({
  cwd: NonBlankString,
  hash: GitGraphCommitHash,
});
export type GitGraphDropStashInput = typeof GitGraphDropStashInput.Type;

export const GitGraphDropStashResult = Schema.Struct({
  /** The reflog message to restore it with. */
  message: Schema.String,
});
export type GitGraphDropStashResult = typeof GitGraphDropStashResult.Type;

export const GitGraphRestoreStashInput = Schema.Struct({
  cwd: NonBlankString,
  hash: GitGraphCommitHash,
  /** The reflog message `git stash list` shows, as the dropped stash had it. */
  message: NonBlankString,
});
export type GitGraphRestoreStashInput = typeof GitGraphRestoreStashInput.Type;

export class GitGraphError extends Schema.TaggedError<GitGraphError>()("GitGraphError", {
  operation: Schema.String,
  cwd: Schema.String,
  detail: Schema.String,
}) {
  override get message(): string {
    return `Git graph ${this.operation} failed in ${this.cwd}: ${this.detail}`;
  }
}

// The panel's RPCs, combined with the other Nexus features' in forkRpc.ts.
export const GIT_GRAPH_WS_METHODS = {
  gitGraphLog: "gitGraph.log",
  gitGraphCommitDetails: "gitGraph.commitDetails",
  gitGraphSearch: "gitGraph.search",
  gitGraphFetch: "gitGraph.fetch",
  gitGraphPushPreview: "gitGraph.pushPreview",
  gitGraphPush: "gitGraph.push",
  gitGraphWorkingChanges: "gitGraph.workingChanges",
  gitGraphCommitChanges: "gitGraph.commitChanges",
  gitGraphStashChanges: "gitGraph.stashChanges",
  gitGraphWatchRefs: "gitGraph.watchRefs",
  gitGraphCreateRef: "gitGraph.createRef",
  gitGraphRenameBranch: "gitGraph.renameBranch",
  gitGraphDeleteRef: "gitGraph.deleteRef",
  gitGraphResetPreview: "gitGraph.resetPreview",
  gitGraphReset: "gitGraph.reset",
  gitGraphStashes: "gitGraph.stashes",
  gitGraphApplyStash: "gitGraph.applyStash",
  gitGraphStashToWorktree: "gitGraph.stashToWorktree",
  gitGraphDropStash: "gitGraph.dropStash",
  gitGraphRestoreStash: "gitGraph.restoreStash",
} as const;

const GitGraphRpcError = Schema.Union([GitGraphError, EnvironmentAuthorizationError]);

export const GIT_GRAPH_RPCS = [
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphLog, {
    payload: GitGraphLogInput,
    success: GitGraphLogResult,
    error: GitGraphRpcError,
  }),
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphCommitDetails, {
    payload: GitGraphCommitDetailsInput,
    success: GitGraphCommitDetails,
    error: GitGraphRpcError,
  }),
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphSearch, {
    payload: GitGraphSearchInput,
    success: GitGraphSearchResult,
    error: GitGraphRpcError,
  }),
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphFetch, {
    payload: GitGraphFetchInput,
    error: GitGraphRpcError,
  }),
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphPushPreview, {
    payload: GitGraphPushPreviewInput,
    success: GitGraphPushPreview,
    error: GitGraphRpcError,
  }),
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphPush, {
    payload: GitGraphPushInput,
    error: GitGraphRpcError,
  }),
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphWorkingChanges, {
    payload: GitGraphWorkingChangesInput,
    success: GitGraphWorkingChanges,
    error: GitGraphRpcError,
  }),
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphCommitChanges, {
    payload: GitGraphCommitChangesInput,
    success: GitGraphChangesResult,
    error: GitGraphRpcError,
  }),
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphStashChanges, {
    payload: GitGraphStashChangesInput,
    success: GitGraphChangesResult,
    error: GitGraphRpcError,
  }),
  // A branch or lightweight tag at a commit; the current checkout is left as it is.
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphCreateRef, {
    payload: GitGraphCreateRefInput,
    error: GitGraphRpcError,
  }),
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphRenameBranch, {
    payload: GitGraphRenameBranchInput,
    error: GitGraphRpcError,
  }),
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphDeleteRef, {
    payload: GitGraphDeleteRefInput,
    success: GitGraphDeleteRefResult,
    error: GitGraphRpcError,
  }),
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphResetPreview, {
    payload: GitGraphResetPreviewInput,
    success: GitGraphResetPreview,
    error: GitGraphRpcError,
  }),
  // Moves the checkout's branch, or detached HEAD, to a commit.
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphReset, {
    payload: GitGraphResetInput,
    error: GitGraphRpcError,
  }),
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphStashes, {
    payload: GitGraphStashesInput,
    success: GitGraphStashesResult,
    error: GitGraphRpcError,
  }),
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphApplyStash, {
    payload: GitGraphApplyStashInput,
    success: GitGraphApplyStashResult,
    error: GitGraphRpcError,
  }),
  // A new worktree on a new branch at the stash's base, with the stash applied there.
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphStashToWorktree, {
    payload: GitGraphStashToWorktreeInput,
    success: GitGraphStashToWorktreeResult,
    error: GitGraphRpcError,
  }),
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphDropStash, {
    payload: GitGraphDropStashInput,
    success: GitGraphDropStashResult,
    error: GitGraphRpcError,
  }),
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphRestoreStash, {
    payload: GitGraphRestoreStashInput,
    error: GitGraphRpcError,
  }),
  // A stamp of HEAD, branches, remotes and tags: sent on subscribing, then whenever it changes,
  // whichever checkout of the repository moved them.
  Rpc.make(GIT_GRAPH_WS_METHODS.gitGraphWatchRefs, {
    payload: GitGraphWatchRefsInput,
    success: Schema.String,
    error: GitGraphRpcError,
    stream: true,
  }),
] as const;

// Reads history as the Diff panel does; fetches, pushes, commits, stashes and resets as the Git actions do.
export const GIT_GRAPH_RPC_POLICIES = {
  [GIT_GRAPH_WS_METHODS.gitGraphLog]: { scope: AuthFilesystemReadScope, aggregate: "review" },
  [GIT_GRAPH_WS_METHODS.gitGraphCommitDetails]: {
    scope: AuthFilesystemReadScope,
    aggregate: "review",
  },
  [GIT_GRAPH_WS_METHODS.gitGraphSearch]: { scope: AuthFilesystemReadScope, aggregate: "review" },
  [GIT_GRAPH_WS_METHODS.gitGraphPushPreview]: { scope: AuthFilesystemReadScope, aggregate: "git" },
  [GIT_GRAPH_WS_METHODS.gitGraphWorkingChanges]: {
    scope: AuthFilesystemReadScope,
    aggregate: "review",
  },
  [GIT_GRAPH_WS_METHODS.gitGraphWatchRefs]: { scope: AuthFilesystemReadScope, aggregate: "review" },
  [GIT_GRAPH_WS_METHODS.gitGraphFetch]: {
    scope: AuthSourceControlWriteScope,
    guarded: true,
    aggregate: "git",
  },
  [GIT_GRAPH_WS_METHODS.gitGraphPush]: {
    scope: AuthSourceControlWriteScope,
    guarded: true,
    aggregate: "git",
  },
  [GIT_GRAPH_WS_METHODS.gitGraphCommitChanges]: {
    scope: AuthSourceControlWriteScope,
    guarded: true,
    aggregate: "git",
  },
  [GIT_GRAPH_WS_METHODS.gitGraphCreateRef]: {
    scope: AuthSourceControlWriteScope,
    guarded: true,
    aggregate: "git",
  },
  [GIT_GRAPH_WS_METHODS.gitGraphRenameBranch]: {
    scope: AuthSourceControlWriteScope,
    guarded: true,
    aggregate: "git",
  },
  [GIT_GRAPH_WS_METHODS.gitGraphDeleteRef]: {
    scope: AuthSourceControlWriteScope,
    guarded: true,
    aggregate: "git",
  },
  [GIT_GRAPH_WS_METHODS.gitGraphResetPreview]: { scope: AuthFilesystemReadScope, aggregate: "git" },
  [GIT_GRAPH_WS_METHODS.gitGraphReset]: {
    scope: AuthSourceControlWriteScope,
    guarded: true,
    aggregate: "git",
  },
  [GIT_GRAPH_WS_METHODS.gitGraphStashChanges]: {
    scope: AuthSourceControlWriteScope,
    guarded: true,
    aggregate: "git",
  },
  [GIT_GRAPH_WS_METHODS.gitGraphStashes]: { scope: AuthFilesystemReadScope, aggregate: "review" },
  [GIT_GRAPH_WS_METHODS.gitGraphApplyStash]: {
    scope: AuthSourceControlWriteScope,
    guarded: true,
    aggregate: "git",
  },
  [GIT_GRAPH_WS_METHODS.gitGraphStashToWorktree]: {
    scope: AuthSourceControlWriteScope,
    guarded: true,
    aggregate: "git",
  },
  [GIT_GRAPH_WS_METHODS.gitGraphDropStash]: {
    scope: AuthSourceControlWriteScope,
    guarded: true,
    aggregate: "git",
  },
  [GIT_GRAPH_WS_METHODS.gitGraphRestoreStash]: {
    scope: AuthSourceControlWriteScope,
    guarded: true,
    aggregate: "git",
  },
} as const satisfies NexusRpcPolicies<typeof GIT_GRAPH_WS_METHODS>;
