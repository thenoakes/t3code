// Fork: how the Cleanup panel orders and summarises what it shows.
import type { RepoCleanupBranch, RepoCleanupWorktree } from "@t3tools/contracts/repoCleanup";

/** What removing a checkout or branch would lose, beyond what a remote or the default holds. */
export interface WorkAtRisk {
  readonly changedFiles: number;
  /** Commits found nowhere else; merged work counts as kept even after a squash. */
  readonly unpushedCommits: number;
}

export const worktreeWorkAtRisk = (worktree: RepoCleanupWorktree): WorkAtRisk => ({
  changedFiles: worktree.changedFiles,
  unpushedCommits: worktree.merged ? 0 : worktree.unpushedCommits,
});

export const branchWorkAtRisk = (branch: RepoCleanupBranch): WorkAtRisk => ({
  changedFiles: 0,
  unpushedCommits: branch.merged ? 0 : branch.unpushedCommits,
});

export const holdsNothingAtRisk = (risk: WorkAtRisk) =>
  risk.changedFiles === 0 && risk.unpushedCommits === 0;

const commitTime = (item: { readonly lastCommit: { readonly committedAt: string } | null }) =>
  item.lastCommit === null ? 0 : Date.parse(item.lastCommit.committedAt) || 0;

/** The main checkout first, then the longest untouched. */
export const sortWorktrees = (worktrees: ReadonlyArray<RepoCleanupWorktree>) =>
  worktrees.toSorted(
    (a, b) => Number(b.isMain) - Number(a.isMain) || commitTime(a) - commitTime(b),
  );

export type BranchFilter = "all" | "merged" | "gone" | "unattached";

/** Branches other than the default, longest untouched first. */
export const visibleBranches = (branches: ReadonlyArray<RepoCleanupBranch>, filter: BranchFilter) =>
  branches
    .filter((branch) => {
      if (branch.isDefault) return false;
      switch (filter) {
        case "merged":
          return branch.merged;
        case "gone":
          return branch.upstreamGone;
        case "unattached":
          return branch.worktreePath === null;
        case "all":
          return true;
      }
    })
    .toSorted((a, b) => commitTime(a) - commitTime(b));

/** A pull request untouched this long is called out as stale. */
export const STALE_PULL_REQUEST_DAYS = 14;

export const daysSince = (isoDate: string, nowMs: number) =>
  Math.max(0, Math.floor((nowMs - (Date.parse(isoDate) || nowMs)) / 86_400_000));

/** Longest without activity first. */
export const sortPullRequestsByActivity = <T extends { readonly updatedAt: string }>(
  pullRequests: ReadonlyArray<T>,
) => pullRequests.toSorted((a, b) => Date.parse(a.updatedAt) - Date.parse(b.updatedAt));
