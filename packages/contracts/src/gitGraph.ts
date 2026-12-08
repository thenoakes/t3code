// Fork: the Git graph panel's history of a thread's checkout, with fetch, push and search.
import * as Schema from "effect/Schema";
import { NonBlankString, NonNegativeInt } from "./baseSchemas.ts";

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

export class GitGraphError extends Schema.TaggedError<GitGraphError>()("GitGraphError", {
  operation: Schema.String,
  cwd: Schema.String,
  detail: Schema.String,
}) {
  override get message(): string {
    return `Git graph ${this.operation} failed in ${this.cwd}: ${this.detail}`;
  }
}
