// Fork: the Git graph panel's read-only history of a thread's checkout.
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import {
  GitGraphError,
  type GitGraphCommit,
  type GitGraphCommitDetails,
  type GitGraphCommitDetailsInput,
  type GitGraphLogInput,
  type GitGraphLogResult,
  type GitGraphRef,
} from "@t3tools/contracts";

import * as ServerConfig from "../config.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as KnownWorkspaces from "../workspace/KnownWorkspaces.ts";

const LOG_FIELDS = ["%H", "%P", "%D", "%an", "%ae", "%aI", "%cn", "%ce", "%cI", "%s"] as const;
const DETAILS_FIELDS = ["%H", "%P", "%an", "%ae", "%aI", "%cn", "%ce", "%cI", "%B"] as const;
const LOG_MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const DETAILS_MAX_OUTPUT_BYTES = 1024 * 1024;

// Only branches, remotes, tags and HEAD label a commit; checkpoint refs and remote HEADs do not.
const DECORATE_ARGS = [
  "--decorate=full",
  "--decorate-refs=HEAD",
  "--decorate-refs=refs/heads/",
  "--decorate-refs=refs/remotes/",
  "--decorate-refs=refs/tags/",
  "--decorate-refs-exclude=refs/remotes/*/HEAD",
];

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
const parseBranchWorktrees = (stdout: string): Map<string, string> => {
  const worktrees = new Map<string, string>();
  for (const line of stdout.split("\n")) {
    const [refName = "", worktreePath = ""] = line.split("\0");
    if (refName.startsWith("refs/heads/") && worktreePath !== "") {
      worktrees.set(refName.slice("refs/heads/".length), worktreePath);
    }
  }
  return worktrees;
};

const withWorktrees = (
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

export class GitGraph extends Context.Service<
  GitGraph,
  {
    readonly log: (input: GitGraphLogInput) => Effect.Effect<GitGraphLogResult, GitGraphError>;
    readonly commitDetails: (
      input: GitGraphCommitDetailsInput,
    ) => Effect.Effect<GitGraphCommitDetails, GitGraphError>;
  }
>()("t3/gitGraph/GitGraph") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const git = yield* GitVcsDriver.GitVcsDriver;
  const knownWorkspaces = yield* KnownWorkspaces.KnownWorkspaces;

  const fail = (operation: string, cwd: string, detail: string) =>
    new GitGraphError({ operation, cwd, detail });

  const canonicalize = (value: string) => {
    const resolved = path.resolve(value);
    return fileSystem.realPath(resolved).pipe(Effect.orElseSucceed(() => resolved));
  };

  const assertKnownWorkspace = Effect.fn("GitGraph.assertKnownWorkspace")(function* (
    operation: string,
    cwd: string,
  ) {
    const [candidate, workspaceRoot] = yield* Effect.all([
      canonicalize(cwd),
      canonicalize(config.cwd),
    ]);
    if (KnownWorkspaces.isWithinRoot(path, candidate, workspaceRoot)) return;
    if (yield* knownWorkspaces.contains(candidate)) return;
    return yield* fail(operation, cwd, "The folder is not a known workspace.");
  });

  const run = (operation: string, cwd: string, args: ReadonlyArray<string>, maxBytes: number) =>
    git
      .execute({
        operation: `GitGraph.${operation}`,
        cwd,
        args,
        allowNonZeroExit: true,
        maxOutputBytes: maxBytes,
        env: { LC_ALL: "C" },
      })
      .pipe(Effect.mapError((cause) => fail(operation, cwd, cause.detail)));

  const log: GitGraph["Service"]["log"] = Effect.fn("GitGraph.log")(function* (input) {
    yield* assertKnownWorkspace("log", input.cwd);
    const head = yield* run(
      "log",
      input.cwd,
      ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"],
      4096,
    );
    if (head.exitCode !== 0) {
      // Exit 1 is a repository with no commits yet; anything else is not a repository.
      if (head.exitCode === 1) return { commits: [], hasMore: false };
      return yield* fail("log", input.cwd, head.stderr.trim() || "Not a Git repository.");
    }
    const logArgs = [
      "log",
      "--topo-order",
      "-z",
      "--no-color",
      "--no-notes",
      "--no-show-signature",
      ...DECORATE_ARGS,
      `--format=${LOG_FIELDS.join("%x00")}`,
      `--skip=${input.skip}`,
      `--max-count=${input.limit + 1}`,
      // Tags are labels here, not tips that start lines of their own.
      ...(input.scope === "all" ? ["--branches", "--remotes"] : []),
      "HEAD",
      "--",
    ];
    // The current checkout's branch is the `head` ref, so a branch's worktree is always another one.
    const [result, branchWorktrees] = yield* Effect.all(
      [
        run("log", input.cwd, logArgs, LOG_MAX_OUTPUT_BYTES),
        run(
          "log",
          input.cwd,
          ["for-each-ref", "--format=%(refname)%00%(worktreepath)", "refs/heads/"],
          LOG_MAX_OUTPUT_BYTES,
        ).pipe(
          Effect.map((worktrees) =>
            worktrees.exitCode === 0 && !worktrees.stdoutTruncated
              ? parseBranchWorktrees(worktrees.stdout)
              : new Map<string, string>(),
          ),
          Effect.orElseSucceed(() => new Map<string, string>()),
        ),
      ],
      { concurrency: "unbounded" },
    );
    if (result.exitCode !== 0) {
      return yield* fail("log", input.cwd, result.stderr.trim() || "git log failed.");
    }
    if (result.stdoutTruncated) {
      return yield* fail("log", input.cwd, "The history page was too large to read.");
    }
    const commits = withWorktrees(parseLog(result.stdout), branchWorktrees);
    return { commits: commits.slice(0, input.limit), hasMore: commits.length > input.limit };
  });

  const commitDetails: GitGraph["Service"]["commitDetails"] = Effect.fn("GitGraph.commitDetails")(
    function* (input) {
      yield* assertKnownWorkspace("commitDetails", input.cwd);
      const result = yield* run(
        "commitDetails",
        input.cwd,
        [
          "show",
          "-s",
          "--no-color",
          "--no-notes",
          "--no-show-signature",
          `--format=${DETAILS_FIELDS.join("%x00")}`,
          `${input.hash}^{commit}`,
          "--",
        ],
        DETAILS_MAX_OUTPUT_BYTES,
      );
      if (result.exitCode !== 0) {
        return yield* fail("commitDetails", input.cwd, result.stderr.trim() || "Commit not found.");
      }
      if (result.stdoutTruncated) {
        return yield* fail("commitDetails", input.cwd, "The commit message was too large to read.");
      }
      const details = parseCommitDetails(result.stdout);
      if (!details) return yield* fail("commitDetails", input.cwd, "Unexpected git output.");
      return details;
    },
  );

  return GitGraph.of({ log, commitDetails });
});

export const layer = Layer.effect(GitGraph, make);
