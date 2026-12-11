// Fork: the Git graph panel's history of a thread's checkout, with fetch, push, search and its
// uncommitted changes.
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";

import {
  GitGraphError,
  type GitGraphChangesResult,
  type GitGraphCommit,
  type GitGraphCommitChangesInput,
  type GitGraphCommitDetails,
  type GitGraphCommitDetailsInput,
  type GitGraphFetchInput,
  type GitGraphLogInput,
  type GitGraphLogResult,
  type GitGraphPushInput,
  type GitGraphPushPreview,
  type GitGraphPushPreviewInput,
  type GitGraphRef,
  type GitGraphScope,
  type GitGraphSearchInput,
  type GitGraphSearchResult,
  type GitGraphStashChangesInput,
  type GitGraphWorkingChanges,
  type GitGraphWorkingChangesInput,
  type ThreadId,
} from "@t3tools/contracts";

import * as ServerConfig from "../config.ts";
import * as GitManager from "../git/GitManager.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as KnownWorkspaces from "../workspace/KnownWorkspaces.ts";

const LOG_FIELDS = ["%H", "%P", "%D", "%an", "%ae", "%aI", "%cn", "%ce", "%cI", "%s"] as const;
const DETAILS_FIELDS = ["%H", "%P", "%an", "%ae", "%aI", "%cn", "%ce", "%cI", "%B"] as const;
const LOG_MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const DETAILS_MAX_OUTPUT_BYTES = 1024 * 1024;
const SMALL_OUTPUT_BYTES = 64 * 1024;
const SEARCH_LIMIT = 1000;
const FETCH_TIMEOUT_MS = 120_000;
// Remote commands fail rather than wait on a credential prompt nobody can answer.
const REMOTE_ENV = { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", LANGUAGE: "C" };

// Tags are labels here, not tips that start lines of their own.
const scopeRevisions = (scope: GitGraphScope) =>
  scope === "all" ? ["--branches", "--remotes", "HEAD"] : ["HEAD"];

/** Git's own explanation of a failed fetch or push, without its advice lines. */
const remoteFailureDetail = (stderr: string, fallback: string) =>
  stderr
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line !== "" && !line.startsWith("hint:"))
    .slice(-12)
    .join("\n") || fallback;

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

/** Writes messages for uncommitted changes and announces that they changed; GitManager's in production. */
export class GitGraphWriter extends Context.Service<
  GitGraphWriter,
  {
    readonly generateChangesMessage: GitManager.GitManager["Service"]["generateChangesMessage"];
    readonly invalidateStatus: (cwd: string) => Effect.Effect<void>;
  }
>()("t3/gitGraph/GitGraph/GitGraphWriter") {}

export const layerWriter = Layer.effect(
  GitGraphWriter,
  Effect.map(GitManager.GitManager, (gitManager) =>
    GitGraphWriter.of({
      generateChangesMessage: gitManager.generateChangesMessage,
      invalidateStatus: gitManager.invalidateStatus,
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
  }
>()("t3/gitGraph/GitGraph") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const git = yield* GitVcsDriver.GitVcsDriver;
  const knownWorkspaces = yield* KnownWorkspaces.KnownWorkspaces;
  const writer = yield* GitGraphWriter;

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

  /** Fetches and pushes, which talk to a remote and, for a push, run the repository's hooks. */
  const runRemote = (
    operation: "fetch" | "push",
    cwd: string,
    args: ReadonlyArray<string>,
    timeoutMs: number | null,
  ) =>
    git
      .execute({
        operation: `GitGraph.${operation}`,
        cwd,
        args,
        allowNonZeroExit: true,
        maxOutputBytes: SMALL_OUTPUT_BYTES,
        timeoutMs,
        env: REMOTE_ENV,
        ...(operation === "push" ? { pushes: true } : {}),
      })
      .pipe(
        Effect.mapError((cause) => fail(operation, cwd, cause.detail)),
        Effect.flatMap((result) =>
          result.exitCode === 0
            ? Effect.void
            : Effect.fail(
                fail(
                  operation,
                  cwd,
                  remoteFailureDetail(result.stderr, `git ${operation} failed.`),
                ),
              ),
        ),
      );

  /** False for a repository with no commits yet; fails when the folder is not a repository. */
  const hasHead = (operation: string, cwd: string) =>
    run(operation, cwd, ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"], 4096).pipe(
      Effect.flatMap((head) =>
        head.exitCode === 0
          ? Effect.succeed(true)
          : head.exitCode === 1
            ? Effect.succeed(false)
            : Effect.fail(fail(operation, cwd, head.stderr.trim() || "Not a Git repository.")),
      ),
    );

  const stdoutLines = (stdout: string) => stdout.split("\n").filter((line) => line.trim() !== "");

  const log: GitGraph["Service"]["log"] = Effect.fn("GitGraph.log")(function* (input) {
    yield* assertKnownWorkspace("log", input.cwd);
    if (!(yield* hasHead("log", input.cwd))) return { commits: [], hasMore: false };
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
      ...scopeRevisions(input.scope),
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

  const search: GitGraph["Service"]["search"] = Effect.fn("GitGraph.search")(function* (input) {
    yield* assertKnownWorkspace("search", input.cwd);
    if (!(yield* hasHead("search", input.cwd))) return { hashes: [], truncated: false };
    const result = yield* run(
      "search",
      input.cwd,
      [
        "log",
        "--topo-order",
        "--no-color",
        "--format=%H",
        "--regexp-ignore-case",
        "--fixed-strings",
        `--grep=${input.query}`,
        `--max-count=${SEARCH_LIMIT + 1}`,
        ...scopeRevisions(input.scope),
        "--",
      ],
      DETAILS_MAX_OUTPUT_BYTES,
    );
    if (result.exitCode !== 0) {
      return yield* fail("search", input.cwd, result.stderr.trim() || "git log failed.");
    }
    const hashes = stdoutLines(result.stdout);
    return { hashes: hashes.slice(0, SEARCH_LIMIT), truncated: hashes.length > SEARCH_LIMIT };
  });

  const fetch: GitGraph["Service"]["fetch"] = Effect.fn("GitGraph.fetch")(function* (input) {
    yield* assertKnownWorkspace("fetch", input.cwd);
    yield* runRemote(
      "fetch",
      input.cwd,
      ["fetch", "--all", "--prune", "--quiet"],
      FETCH_TIMEOUT_MS,
    );
  });

  /** The branch's upstream remote and branch, or null; fails when the branch does not exist. */
  const readUpstream = Effect.fn("GitGraph.readUpstream")(function* (
    operation: string,
    cwd: string,
    branch: string,
  ) {
    const result = yield* run(
      operation,
      cwd,
      [
        "for-each-ref",
        "--format=%(refname)%00%(upstream:remotename)%00%(upstream:remoteref)",
        `refs/heads/${branch}`,
      ],
      SMALL_OUTPUT_BYTES,
    );
    const line = stdoutLines(result.stdout).find((entry) =>
      entry.startsWith(`refs/heads/${branch}\0`),
    );
    if (result.exitCode !== 0 || line === undefined) {
      return yield* fail(operation, cwd, `There is no local branch named ${branch}.`);
    }
    const [, remote = "", remoteRef = ""] = line.split("\0");
    return remote !== "" && remoteRef.startsWith("refs/heads/")
      ? { remote, branch: remoteRef.slice("refs/heads/".length) }
      : null;
  });

  const pushPreview: GitGraph["Service"]["pushPreview"] = Effect.fn("GitGraph.pushPreview")(
    function* (input) {
      yield* assertKnownWorkspace("pushPreview", input.cwd);
      const [remotesResult, upstream] = yield* Effect.all(
        [
          run("pushPreview", input.cwd, ["remote"], SMALL_OUTPUT_BYTES),
          readUpstream("pushPreview", input.cwd, input.branch),
        ],
        { concurrency: "unbounded" },
      );
      const remotes = stdoutLines(remotesResult.stdout);
      if (input.remote !== undefined && !remotes.includes(input.remote)) {
        return yield* fail("pushPreview", input.cwd, `There is no remote named ${input.remote}.`);
      }
      const remote =
        input.remote ??
        upstream?.remote ??
        (remotes.includes("origin") ? "origin" : (remotes[0] ?? null));
      const isUpstream = upstream !== null && remote === upstream.remote;
      const remoteBranch = isUpstream ? upstream.branch : input.branch;
      const empty = { remotes, remote, remoteBranch, isUpstream, remoteExists: false };
      if (remote === null) return { ...empty, ahead: 0, behind: 0 };
      const counts = yield* run(
        "pushPreview",
        input.cwd,
        [
          "rev-list",
          "--left-right",
          "--count",
          `refs/heads/${input.branch}...refs/remotes/${remote}/${remoteBranch}`,
          "--",
        ],
        SMALL_OUTPUT_BYTES,
      );
      const [ahead, behind] = counts.stdout.trim().split(/\s+/).map(Number);
      // A missing remote-tracking branch fails the range: the branch is new on that remote.
      if (counts.exitCode !== 0 || !Number.isInteger(ahead) || !Number.isInteger(behind)) {
        return { ...empty, ahead: 0, behind: 0 };
      }
      return { ...empty, remoteExists: true, ahead: ahead!, behind: behind! };
    },
  );

  const push: GitGraph["Service"]["push"] = Effect.fn("GitGraph.push")(function* (input) {
    yield* assertKnownWorkspace("push", input.cwd);
    const upstream = yield* readUpstream("push", input.cwd, input.branch);
    yield* runRemote(
      "push",
      input.cwd,
      [
        "push",
        // Without a value the lease is the remote-tracking branch, as of the last fetch.
        ...(input.forceWithLease ? ["--force-with-lease"] : []),
        ...(upstream === null ? ["--set-upstream"] : []),
        "--",
        input.remote,
        `refs/heads/${input.branch}:refs/heads/${input.remoteBranch}`,
      ],
      // Push hooks such as test runs may take as long as they need.
      null,
    );
  });

  const workingChanges: GitGraph["Service"]["workingChanges"] = Effect.fn(
    "GitGraph.workingChanges",
  )(function* (input) {
    yield* assertKnownWorkspace("workingChanges", input.cwd);
    const result = yield* run(
      "workingChanges",
      input.cwd,
      ["--no-optional-locks", "status", "--porcelain=v1", "-z", "--untracked-files=normal"],
      LOG_MAX_OUTPUT_BYTES,
    );
    if (result.exitCode !== 0) {
      return yield* fail("workingChanges", input.cwd, result.stderr.trim() || "git status failed.");
    }
    return parseWorkingChanges(result.stdout);
  });

  const generateMessage = (
    operation: string,
    input: { readonly cwd: string; readonly threadId?: ThreadId },
    scope: "staged" | "all",
  ) =>
    writer.generateChangesMessage({ cwd: input.cwd, scope, threadId: input.threadId }).pipe(
      Effect.mapError((cause) => fail(operation, input.cwd, cause.message)),
      Effect.filterOrFail(
        (message) => message !== null,
        () =>
          fail(
            operation,
            input.cwd,
            scope === "staged" ? "Nothing is staged." : "There are no changes.",
          ),
      ),
    );

  const commitChanges: GitGraph["Service"]["commitChanges"] = Effect.fn("GitGraph.commitChanges")(
    function* (input) {
      yield* assertKnownWorkspace("commitChanges", input.cwd);
      const message = yield* generateMessage("commitChanges", input, input.scope);
      yield* git
        .commit(
          input.cwd,
          message.subject,
          message.body,
          input.scope === "all" ? { stage: {} } : undefined,
        )
        .pipe(
          Effect.mapError((cause) => fail("commitChanges", input.cwd, cause.detail)),
          Effect.ensuring(writer.invalidateStatus(input.cwd)),
        );
      return { subject: message.subject };
    },
  );

  const stashChanges: GitGraph["Service"]["stashChanges"] = Effect.fn("GitGraph.stashChanges")(
    function* (input) {
      yield* assertKnownWorkspace("stashChanges", input.cwd);
      const message = yield* generateMessage("stashChanges", input, "all");
      const result = yield* run(
        "stashChanges",
        input.cwd,
        ["stash", "push", "--include-untracked", "--message", message.subject],
        SMALL_OUTPUT_BYTES,
      ).pipe(Effect.ensuring(writer.invalidateStatus(input.cwd)));
      if (result.exitCode !== 0) {
        return yield* fail("stashChanges", input.cwd, result.stderr.trim() || "git stash failed.");
      }
      return { subject: message.subject };
    },
  );

  return GitGraph.of({
    log,
    commitDetails,
    search,
    fetch,
    pushPreview,
    push,
    workingChanges,
    commitChanges,
    stashChanges,
  });
});

export const layer = Layer.effect(GitGraph, make);
