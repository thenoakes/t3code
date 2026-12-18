// Fork: the Cleanup panel's view of a repository's worktrees and local branches.
import * as Rpc from "effect/rpc/Rpc";
import * as Schema from "effect/Schema";
import { NonBlankString, NonNegativeInt, ProjectId, ThreadId } from "./baseSchemas.ts";
import {
  AuthFilesystemReadScope,
  AuthSourceControlWriteScope,
  EnvironmentAuthorizationError,
} from "./auth.ts";
import type { NexusRpcPolicies } from "./forkRpcPolicy.ts";

export const RepoCleanupScanInput = Schema.Struct({
  cwd: NonBlankString,
  /** Threads of this project are matched to branches as well as to worktree folders. */
  projectId: ProjectId,
});
export type RepoCleanupScanInput = typeof RepoCleanupScanInput.Type;

export const RepoCleanupThread = Schema.Struct({
  threadId: ThreadId,
  title: Schema.String,
  updatedAt: Schema.String,
  archivedAt: Schema.NullOr(Schema.String),
});
export type RepoCleanupThread = typeof RepoCleanupThread.Type;

export const RepoCleanupPullRequest = Schema.Struct({
  number: Schema.Number,
  title: Schema.String,
  url: Schema.String,
  state: Schema.Literals(["open", "closed", "merged"]),
});
export type RepoCleanupPullRequest = typeof RepoCleanupPullRequest.Type;

export const RepoCleanupCommit = Schema.Struct({
  committedAt: Schema.String,
  subject: Schema.String,
});
export type RepoCleanupCommit = typeof RepoCleanupCommit.Type;

export const RepoCleanupBranch = Schema.Struct({
  name: Schema.String,
  isDefault: Schema.Boolean,
  /** Short upstream name such as `origin/feat`, or null when the branch tracks nothing. */
  upstream: Schema.NullOr(Schema.String),
  /** The tracked upstream is gone from the remote. */
  upstreamGone: Schema.Boolean,
  /** Commits on no remote-tracking branch: the work only this checkout holds. */
  unpushedCommits: NonNegativeInt,
  /** Its work is on the default branch: reachable, squash-merged, or its pull request merged. */
  merged: Schema.Boolean,
  lastCommit: Schema.NullOr(RepoCleanupCommit),
  worktreePath: Schema.NullOr(Schema.String),
  pullRequest: Schema.NullOr(RepoCleanupPullRequest),
  threads: Schema.Array(RepoCleanupThread),
});
export type RepoCleanupBranch = typeof RepoCleanupBranch.Type;

export const RepoCleanupWorktree = Schema.Struct({
  path: Schema.String,
  isMain: Schema.Boolean,
  /** Null when HEAD is detached. */
  branch: Schema.NullOr(Schema.String),
  /** The folder is gone and git only remembers it. */
  missing: Schema.Boolean,
  locked: Schema.Boolean,
  /** Files with uncommitted changes, untracked ones included. */
  changedFiles: NonNegativeInt,
  unpushedCommits: NonNegativeInt,
  merged: Schema.Boolean,
  lastCommit: Schema.NullOr(RepoCleanupCommit),
  pullRequest: Schema.NullOr(RepoCleanupPullRequest),
  threads: Schema.Array(RepoCleanupThread),
});
export type RepoCleanupWorktree = typeof RepoCleanupWorktree.Type;

export const RepoCleanupScanResult = Schema.Struct({
  /** Short name such as `origin/main`, or null when it could not be found. */
  defaultBranch: Schema.NullOr(Schema.String),
  worktrees: Schema.Array(RepoCleanupWorktree),
  branches: Schema.Array(RepoCleanupBranch),
});
export type RepoCleanupScanResult = typeof RepoCleanupScanResult.Type;

export const RepoCleanupMeasureInput = Schema.Struct({
  cwd: NonBlankString,
  worktreePath: NonBlankString,
});
export type RepoCleanupMeasureInput = typeof RepoCleanupMeasureInput.Type;

export const RepoCleanupMeasureResult = Schema.Struct({
  /** Bytes freed by removing the folder; null when the walk could not finish. */
  bytes: Schema.NullOr(NonNegativeInt),
});
export type RepoCleanupMeasureResult = typeof RepoCleanupMeasureResult.Type;

export const RepoCleanupDeleteBranchInput = Schema.Struct({
  cwd: NonBlankString,
  branch: NonBlankString,
  /** `git branch -D`: deletes even when the branch is not merged into its upstream. */
  force: Schema.Boolean,
});
export type RepoCleanupDeleteBranchInput = typeof RepoCleanupDeleteBranchInput.Type;

export class RepoCleanupError extends Schema.TaggedError<RepoCleanupError>()("RepoCleanupError", {
  operation: Schema.String,
  cwd: Schema.String,
  detail: Schema.String,
}) {
  override get message(): string {
    return `Cleanup ${this.operation} failed in ${this.cwd}: ${this.detail}`;
  }
}

// The panel's RPCs, combined with the other Nexus features' in forkRpc.ts.
export const REPO_CLEANUP_WS_METHODS = {
  repoCleanupScan: "repoCleanup.scan",
  repoCleanupMeasure: "repoCleanup.measure",
  repoCleanupDeleteBranch: "repoCleanup.deleteBranch",
} as const;

const RepoCleanupRpcError = Schema.Union([RepoCleanupError, EnvironmentAuthorizationError]);

export const REPO_CLEANUP_RPCS = [
  Rpc.make(REPO_CLEANUP_WS_METHODS.repoCleanupScan, {
    payload: RepoCleanupScanInput,
    success: RepoCleanupScanResult,
    error: RepoCleanupRpcError,
  }),
  Rpc.make(REPO_CLEANUP_WS_METHODS.repoCleanupMeasure, {
    payload: RepoCleanupMeasureInput,
    success: RepoCleanupMeasureResult,
    error: RepoCleanupRpcError,
  }),
  Rpc.make(REPO_CLEANUP_WS_METHODS.repoCleanupDeleteBranch, {
    payload: RepoCleanupDeleteBranchInput,
    error: RepoCleanupRpcError,
  }),
] as const;

// Reads repository state and folder sizes; deletes branches as the Git actions do.
export const REPO_CLEANUP_RPC_POLICIES = {
  [REPO_CLEANUP_WS_METHODS.repoCleanupScan]: { scope: AuthFilesystemReadScope, aggregate: "git" },
  [REPO_CLEANUP_WS_METHODS.repoCleanupMeasure]: {
    scope: AuthFilesystemReadScope,
    aggregate: "workspace",
  },
  [REPO_CLEANUP_WS_METHODS.repoCleanupDeleteBranch]: {
    scope: AuthSourceControlWriteScope,
    guarded: true,
    aggregate: "git",
  },
} as const satisfies NexusRpcPolicies<typeof REPO_CLEANUP_WS_METHODS>;
