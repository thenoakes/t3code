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
] as const;

// Reads history as the Diff panel does; fetches, pushes, commits and stashes as the Git actions do.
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
  [GIT_GRAPH_WS_METHODS.gitGraphStashChanges]: {
    scope: AuthSourceControlWriteScope,
    guarded: true,
    aggregate: "git",
  },
} as const satisfies NexusRpcPolicies<typeof GIT_GRAPH_WS_METHODS>;
