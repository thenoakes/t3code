// Fork: readers for the Git output the Git graph asks for.
import type {
  GitGraphCommit,
  GitGraphCommitDetails,
  GitGraphRef,
  GitGraphWorkingChanges,
} from "@t3tools/contracts/gitGraph";

export const LOG_FIELDS = [
  "%H",
  "%P",
  "%D",
  "%an",
  "%ae",
  "%aI",
  "%cn",
  "%ce",
  "%cI",
  "%s",
] as const;
export const DETAILS_FIELDS = ["%H", "%P", "%an", "%ae", "%aI", "%cn", "%ce", "%cI", "%B"] as const;

/** Git's own explanation of a failed fetch or push, without its advice lines. */
export const remoteFailureDetail = (stderr: string, fallback: string) =>
  stderr
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line !== "" && !line.startsWith("hint:"))
    .slice(-12)
    .join("\n") || fallback;

/** Splits `git log -z` output into its NUL-separated records of `width` fields. */
const nulRecords = (stdout: string, width: number): string[][] => {
  const fields = stdout.split("\0");
  // Each record ends in a NUL, which leaves one empty field after the last.
  if (fields.length % width === 1 && fields.at(-1)?.trim() === "") fields.pop();
  const records: string[][] = [];
  for (let index = 0; index + width <= fields.length; index += width) {
    records.push(fields.slice(index, index + width));
  }
  return records;
};

const splitParents = (value: string) => value.split(" ").filter((parent) => parent.length > 0);

/** Reads a `%D` decoration list made with `--decorate=full`. */
export const parseRefs = (decorations: string): GitGraphRef[] => {
  const refs: GitGraphRef[] = [];
  for (const raw of decorations.split(", ")) {
    const entry = raw.trim();
    if (entry === "") continue;
    if (entry === "HEAD") {
      refs.push({ kind: "head", name: "HEAD" });
    } else if (entry.startsWith("HEAD -> refs/heads/")) {
      refs.push({ kind: "head", name: entry.slice("HEAD -> refs/heads/".length) });
    } else if (entry.startsWith("tag: refs/tags/")) {
      refs.push({ kind: "tag", name: entry.slice("tag: refs/tags/".length) });
    } else if (entry.startsWith("refs/heads/")) {
      refs.push({ kind: "branch", name: entry.slice("refs/heads/".length) });
    } else if (entry.startsWith("refs/remotes/")) {
      const name = entry.slice("refs/remotes/".length);
      if (!name.endsWith("/HEAD")) refs.push({ kind: "remote", name });
    }
  }
  return refs;
};

/** Reads `for-each-ref --format=%(refname)%00%(worktreepath)` into branch → worktree. */
export const parseBranchWorktrees = (stdout: string): Map<string, string> => {
  const worktrees = new Map<string, string>();
  for (const line of stdout.split("\n")) {
    const [refName = "", worktreePath = ""] = line.split("\0");
    if (refName.startsWith("refs/heads/") && worktreePath !== "") {
      worktrees.set(refName.slice("refs/heads/".length), worktreePath);
    }
  }
  return worktrees;
};

export const withWorktrees = (
  commits: ReadonlyArray<GitGraphCommit>,
  worktrees: ReadonlyMap<string, string>,
): GitGraphCommit[] =>
  commits.map((commit) =>
    commit.refs.some((ref) => ref.kind === "branch" && worktrees.has(ref.name))
      ? {
          ...commit,
          refs: commit.refs.map((ref) => {
            const worktreePath = ref.kind === "branch" ? worktrees.get(ref.name) : undefined;
            return worktreePath === undefined ? ref : { ...ref, worktreePath };
          }),
        }
      : commit,
  );

export const parseLog = (stdout: string): GitGraphCommit[] =>
  nulRecords(stdout, LOG_FIELDS.length).map(
    ([
      hash = "",
      parents = "",
      decorations = "",
      author = "",
      authorEmail = "",
      authoredAt = "",
      committer = "",
      committerEmail = "",
      committedAt = "",
      subject = "",
    ]) => ({
      hash,
      parents: splitParents(parents),
      refs: parseRefs(decorations),
      author,
      authorEmail,
      authoredAt,
      committer,
      committerEmail,
      committedAt,
      subject,
    }),
  );

// Both sides of an unmerged path are one of these pairs in porcelain status.
const UNMERGED = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);

/** Counts `git status --porcelain=v1 -z` entries; a rename's source path is its own field. */
export const parseWorkingChanges = (stdout: string): GitGraphWorkingChanges => {
  const counts = { staged: 0, unstaged: 0, untracked: 0 };
  const fields = stdout.split("\0");
  for (let index = 0; index < fields.length; index++) {
    const entry = fields[index]!;
    if (entry.length < 4) continue;
    const xy = entry.slice(0, 2);
    if (xy === "??") counts.untracked++;
    else if (xy === "!!") continue;
    else if (UNMERGED.has(xy)) counts.unstaged++;
    else {
      if (xy[0] !== " ") counts.staged++;
      if (xy[1] !== " ") counts.unstaged++;
    }
    if (xy[0] === "R" || xy[0] === "C") index++;
  }
  return counts;
};

export const parseCommitDetails = (stdout: string): GitGraphCommitDetails | null => {
  const fields = stdout.split("\0");
  if (fields.length < DETAILS_FIELDS.length) return null;
  const [
    hash = "",
    parents = "",
    author = "",
    authorEmail = "",
    authoredAt = "",
    committer = "",
    committerEmail = "",
    committedAt = "",
  ] = fields;
  // The message is last, so a NUL inside it (which Git allows) stays part of it.
  const message = fields.slice(DETAILS_FIELDS.length - 1).join("\0");
  return {
    hash,
    parents: splitParents(parents),
    author,
    authorEmail,
    authoredAt,
    committer,
    committerEmail,
    committedAt,
    message: message.replace(/\s+$/, ""),
  };
};
