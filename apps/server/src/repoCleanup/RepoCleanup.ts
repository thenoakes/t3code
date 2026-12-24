// Fork: the Cleanup panel's facts about a repository's worktrees and local branches, so the user
// can judge what to remove. It decides nothing; removal is one item at a time from the panel.
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";

import {
  RepoCleanupError,
  type RepoCleanupBranch,
  type RepoCleanupCommit,
  type RepoCleanupDeleteBranchInput,
  type RepoCleanupMeasureInput,
  type RepoCleanupMeasureResult,
  type RepoCleanupPullRequest,
  type RepoCleanupScanInput,
  type RepoCleanupScanResult,
  type RepoCleanupThread,
  type RepoCleanupWorktree,
} from "@t3tools/contracts/repoCleanup";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";

import * as ServerConfig from "../config.ts";
import * as GitManager from "../git/GitManager.ts";
import * as PullRequestService from "../pullRequest/PullRequestService.ts";
import { storageCleanupPullRequestMerged } from "../storageCleanup.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as KnownWorkspaces from "../workspace/KnownWorkspaces.ts";
import { measureFolder } from "./measureFolder.ts";

const OUTPUT_BYTES = 4 * 1024 * 1024;
const GIT_CONCURRENCY = 8;
const PULL_REQUEST_TIMEOUT = "10 seconds";
const PULL_REQUEST_LIST_LIMIT = 500;
const MEASURE_TIMEOUT_MS = 120_000;
// Squash merges are looked for among the default branch's commits from this many days back.
const SQUASH_WINDOW_DAYS = 90;
const SQUASH_WINDOW_MAX_COMMITS = 5000;
// How long after a branch's last commit its squash merge may land and still be looked for.
const SQUASH_LAG_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;
const LANDED_CHANGES_BYTES = 32 * 1024 * 1024;

const countReachable = (graph: ReadonlyMap<string, ReadonlyArray<string>>, tip: string) => {
  if (!graph.has(tip)) return 0;
  const seen = new Set([tip]);
  const pending = [tip];
  for (let sha = pending.pop(); sha !== undefined; sha = pending.pop()) {
    for (const parent of graph.get(sha) ?? []) {
      if (graph.has(parent) && !seen.has(parent)) {
        seen.add(parent);
        pending.push(parent);
      }
    }
  }
  return seen.size;
};

const changeKey = (numstatLines: ReadonlyArray<string>) =>
  numstatLines
    .map((line) => line.trim())
    .filter((line) => line !== "")
    .toSorted()
    .join("\n");

const BRANCH_FIELDS = [
  "%(refname:short)",
  "%(objectname)",
  "%(upstream:short)",
  "%(upstream:track)",
  "%(worktreepath)",
  "%(committerdate:iso-strict)",
  "%(subject)",
].join("%00");

interface ListedWorktree {
  readonly path: string;
  readonly head: string | null;
  readonly branch: string | null;
  readonly missing: boolean;
  readonly locked: boolean;
}

/** Reads `git worktree list --porcelain`; the first entry is the main worktree. */
const parseWorktreeList = (stdout: string): ListedWorktree[] => {
  const worktrees: ListedWorktree[] = [];
  for (const block of stdout.split(/\n\n+/)) {
    const lines = block.split("\n").filter((line) => line !== "");
    const pathLine = lines.find((line) => line.startsWith("worktree "));
    if (pathLine === undefined || lines.includes("bare")) continue;
    const headLine = lines.find((line) => line.startsWith("HEAD "));
    const branchLine = lines.find((line) => line.startsWith("branch refs/heads/"));
    worktrees.push({
      path: pathLine.slice("worktree ".length),
      head: headLine?.slice("HEAD ".length) ?? null,
      branch: branchLine?.slice("branch refs/heads/".length) ?? null,
      missing: lines.some((line) => line === "prunable" || line.startsWith("prunable ")),
      locked: lines.some((line) => line === "locked" || line.startsWith("locked ")),
    });
  }
  return worktrees;
};

interface ListedBranch {
  readonly name: string;
  readonly sha: string;
  readonly upstream: string | null;
  readonly upstreamGone: boolean;
  readonly worktreePath: string | null;
  readonly lastCommit: RepoCleanupCommit | null;
}

const parseBranches = (stdout: string): ListedBranch[] =>
  stdout
    .split("\n")
    .filter((line) => line !== "")
    .map((line) => {
      const [
        name = "",
        sha = "",
        upstream = "",
        track = "",
        worktreePath = "",
        date = "",
        ...rest
      ] = line.split("\0");
      return {
        name,
        sha,
        upstream: upstream === "" ? null : upstream,
        upstreamGone: track === "[gone]",
        worktreePath: worktreePath === "" ? null : worktreePath,
        lastCommit: date === "" ? null : { committedAt: date, subject: rest.join("\0") },
      };
    });

export class RepoCleanup extends Context.Service<
  RepoCleanup,
  {
    readonly scan: (
      input: RepoCleanupScanInput,
    ) => Effect.Effect<RepoCleanupScanResult, RepoCleanupError>;
    readonly measure: (
      input: RepoCleanupMeasureInput,
    ) => Effect.Effect<RepoCleanupMeasureResult, RepoCleanupError>;
    readonly deleteBranch: (
      input: RepoCleanupDeleteBranchInput,
    ) => Effect.Effect<void, RepoCleanupError>;
  }
>()("t3/repoCleanup/RepoCleanup") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const git = yield* GitVcsDriver.GitVcsDriver;
  const gitManager = yield* GitManager.GitManager;
  const pullRequests = yield* PullRequestService.PullRequestService;
  const knownWorkspaces = yield* KnownWorkspaces.KnownWorkspaces;
  const sql = yield* SqlClient.SqlClient;

  const fail = (operation: string, cwd: string, detail: string) =>
    new RepoCleanupError({ operation, cwd, detail });

  const canonicalize = (value: string) => {
    const resolved = path.resolve(value);
    return fileSystem.realPath(resolved).pipe(Effect.orElseSucceed(() => resolved));
  };

  const assertKnownWorkspace = Effect.fn("RepoCleanup.assertKnownWorkspace")(function* (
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

  const run = (operation: string, cwd: string, args: ReadonlyArray<string>) =>
    git
      .execute({
        operation: `RepoCleanup.${operation}`,
        cwd,
        args,
        allowNonZeroExit: true,
        maxOutputBytes: OUTPUT_BYTES,
        env: { LC_ALL: "C" },
      })
      .pipe(Effect.mapError((cause) => fail(operation, cwd, cause.detail)));

  const listWorktrees = Effect.fn("RepoCleanup.listWorktrees")(function* (
    operation: string,
    cwd: string,
  ) {
    const result = yield* run(operation, cwd, ["worktree", "list", "--porcelain"]);
    if (result.exitCode !== 0) {
      return yield* fail(operation, cwd, result.stderr.trim() || "git worktree list failed.");
    }
    return parseWorktreeList(result.stdout);
  });

  /** `origin/main` as a full ref, or null when the repository has no remote default. */
  const resolveDefaultRef = Effect.fn("RepoCleanup.resolveDefaultRef")(
    function* (cwd: string) {
      const remote = yield* git.resolvePrimaryRemoteName(cwd);
      const branch = yield* git.resolveDefaultBranchName(cwd, remote);
      return branch === null ? null : `refs/remotes/${remote}/${branch}`;
    },
    Effect.orElseSucceed(() => null),
  );

  /**
   * Recent commits on the default branch keyed by which files they changed and by how many lines,
   * the cheap first match for spotting a squash merge.
   */
  const readLandedChanges = Effect.fn("RepoCleanup.readLandedChanges")(
    function* (cwd: string, defaultRef: string) {
      const result = yield* git
        .execute({
          operation: "RepoCleanup.landedChanges",
          cwd,
          args: [
            "log",
            "--no-merges",
            "--no-renames",
            "--format=%x00%H",
            "--numstat",
            `--since=${SQUASH_WINDOW_DAYS} days ago`,
            `-n${SQUASH_WINDOW_MAX_COMMITS}`,
            defaultRef,
          ],
          allowNonZeroExit: true,
          maxOutputBytes: LANDED_CHANGES_BYTES,
          env: { LC_ALL: "C" },
        })
        .pipe(Effect.mapError((cause) => fail("squash", cwd, cause.detail)));
      const byChange = new Map<string, string[]>();
      if (result.exitCode !== 0) return byChange;
      for (const chunk of result.stdout.split("\0")) {
        const [sha = "", ...lines] = chunk.trim().split("\n");
        const key = changeKey(lines);
        if (sha === "" || key === "") continue;
        byChange.set(key, [...(byChange.get(key) ?? []), sha]);
      }
      return byChange;
    },
    Effect.orElseSucceed(() => new Map<string, string[]>()),
  );

  const patchId = Effect.fn("RepoCleanup.patchId")(function* (
    cwd: string,
    args: ReadonlyArray<string>,
  ) {
    const diff = yield* run("squash", cwd, args);
    if (diff.exitCode !== 0 || diff.stdout === "") return null;
    const id = yield* git
      .execute({
        operation: "RepoCleanup.patchId",
        cwd,
        args: ["patch-id", "--stable"],
        stdin: diff.stdout,
        allowNonZeroExit: true,
        env: { LC_ALL: "C" },
      })
      .pipe(Effect.mapError((cause) => fail("squash", cwd, cause.detail)));
    return id.exitCode === 0 ? (id.stdout.split(" ")[0] ?? null) : null;
  });

  const readBranchChange = (cwd: string, range: string) =>
    run("squash", cwd, ["diff", "--numstat", "--no-renames", range]).pipe(
      Effect.map((stat) => (stat.exitCode === 0 ? changeKey(stat.stdout.split("\n")) : "")),
      Effect.orElseSucceed(() => ""),
    );

  const samePatchAsAny = Effect.fn("RepoCleanup.samePatchAsAny")(
    function* (cwd: string, range: string, shas: ReadonlyArray<string>) {
      const branchPatch = yield* patchId(cwd, ["diff", "--no-renames", range]);
      if (branchPatch === null) return false;
      for (const sha of shas) {
        if ((yield* patchId(cwd, ["show", "--no-renames", "--format=", sha])) === branchPatch) {
          return true;
        }
      }
      return false;
    },
    Effect.orElseSucceed(() => false),
  );

  /**
   * Branches whose whole diff from the default already landed there as one commit, as a squash
   * merge without a pull request leaves it. A file-level match is confirmed by patch id.
   */
  const findSquashed = Effect.fn("RepoCleanup.findSquashed")(function* (
    cwd: string,
    defaultRef: string,
    candidates: ReadonlyArray<ListedBranch>,
  ) {
    if (candidates.length === 0) return new Set<string>();
    const range = (branch: ListedBranch) => `${defaultRef}...refs/heads/${branch.name}`;
    const [landed, changes] = yield* Effect.all(
      [
        readLandedChanges(cwd, defaultRef),
        Effect.forEach(candidates, (branch) => readBranchChange(cwd, range(branch)), {
          concurrency: GIT_CONCURRENCY,
        }),
      ],
      { concurrency: "unbounded" },
    );
    const squashed = yield* Effect.forEach(
      candidates,
      (branch, index) => {
        const shas = landed.get(changes[index] ?? "");
        return shas === undefined
          ? Effect.succeed(false)
          : samePatchAsAny(cwd, range(branch), shas);
      },
      { concurrency: GIT_CONCURRENCY },
    );
    return new Set(candidates.filter((_, index) => squashed[index]).map((branch) => branch.name));
  });

  const countUnpushed = (cwd: string, revision: string) =>
    run("countUnpushed", cwd, ["rev-list", "--count", revision, "--not", "--remotes", "--"]).pipe(
      Effect.map((result) => {
        const count = Number(result.stdout.trim());
        return result.exitCode === 0 && Number.isInteger(count) ? count : 0;
      }),
    );

  /** Commits no remote has, child to parents, from one walk over every local branch. */
  const readUnpushedGraph = (cwd: string) =>
    run("countUnpushed", cwd, ["rev-list", "--parents", "--branches", "--not", "--remotes"]).pipe(
      Effect.map((result) => {
        if (result.exitCode !== 0) return null;
        const graph = new Map<string, ReadonlyArray<string>>();
        for (const line of result.stdout.split("\n")) {
          const [sha = "", ...parents] = line.split(" ");
          if (sha !== "") graph.set(sha, parents);
        }
        return graph;
      }),
      Effect.orElseSucceed(() => null),
    );

  const countChangedFiles = (worktreePath: string) =>
    run("countChangedFiles", worktreePath, ["status", "--porcelain=v1", "-z"]).pipe(
      Effect.map((result) =>
        result.exitCode === 0 ? result.stdout.split("\0").filter((e) => /^.. /.test(e)).length : 0,
      ),
    );

  const readThreads = Effect.fn("RepoCleanup.readThreads")(function* (input: RepoCleanupScanInput) {
    const rows = yield* sql<{
      readonly threadId: string;
      readonly title: string;
      readonly updatedAt: string;
      readonly archivedAt: string | null;
      readonly projectId: string;
      readonly worktreePath: string | null;
      readonly branch: string | null;
    }>`
      SELECT thread_id AS threadId, title, updated_at AS updatedAt, archived_at AS archivedAt,
        project_id AS projectId,
        json_extract(payload_json, '$.worktreePath') AS worktreePath,
        json_extract(payload_json, '$.branch') AS branch
      FROM orchestration_v2_projection_threads
      WHERE deleted_at IS NULL
        AND (project_id = ${input.projectId}
          OR json_extract(payload_json, '$.worktreePath') IS NOT NULL)
    `.pipe(
      NodeSqliteClient.readOnly,
      Effect.mapError((cause) => fail("scan", input.cwd, String(cause))),
    );
    const toThread = (row: (typeof rows)[number]): RepoCleanupThread => ({
      threadId: ThreadId.make(row.threadId),
      title: row.title,
      updatedAt: row.updatedAt,
      archivedAt: row.archivedAt,
    });
    const byWorktree = new Map<string, RepoCleanupThread[]>();
    const byBranch = new Map<string, RepoCleanupThread[]>();
    for (const row of rows) {
      if (row.worktreePath !== null) {
        const key = path.resolve(row.worktreePath);
        byWorktree.set(key, [...(byWorktree.get(key) ?? []), toThread(row)]);
      }
      if (row.branch !== null && row.projectId === input.projectId) {
        byBranch.set(row.branch, [...(byBranch.get(row.branch) ?? []), toThread(row)]);
      }
    }
    return { byWorktree, byBranch };
  });

  const lookupPullRequest = (cwd: string, branch: string) =>
    gitManager.branchPullRequest({ cwd, branch }).pipe(
      Effect.timeout(PULL_REQUEST_TIMEOUT),
      Effect.orElseSucceed(() => null),
    );

  /** The user's pull requests by head branch, newest first, in one host call. */
  const listPullRequests = (input: RepoCleanupScanInput) =>
    pullRequests
      .list({
        state: "all",
        involvement: "authored",
        projectId: input.projectId,
        limit: PULL_REQUEST_LIST_LIMIT,
      })
      .pipe(
        Effect.map((result) => {
          const byBranch = new Map<string, (typeof result.entries)[number]>();
          const newestFirst = result.entries.toSorted((a, b) =>
            b.updatedAt.localeCompare(a.updatedAt),
          );
          for (const entry of newestFirst) {
            if (!byBranch.has(entry.headBranch)) byBranch.set(entry.headBranch, entry);
          }
          return byBranch;
        }),
        Effect.orElseSucceed(() => new Map()),
      );

  const scan: RepoCleanup["Service"]["scan"] = Effect.fn("RepoCleanup.scan")(function* (input) {
    yield* assertKnownWorkspace("scan", input.cwd);
    const [listed, defaultRef, branchesResult, threads] = yield* Effect.all(
      [
        listWorktrees("scan", input.cwd),
        resolveDefaultRef(input.cwd),
        run("scan", input.cwd, ["for-each-ref", `--format=${BRANCH_FIELDS}`, "refs/heads"]),
        readThreads(input),
      ],
      { concurrency: "unbounded" },
    );
    if (branchesResult.exitCode !== 0) {
      return yield* fail(
        "scan",
        input.cwd,
        branchesResult.stderr.trim() || "git for-each-ref failed.",
      );
    }
    const branches = parseBranches(branchesResult.stdout);
    const defaultBranch = defaultRef?.slice("refs/remotes/".length) ?? null;
    const defaultName = defaultBranch?.slice(defaultBranch.indexOf("/") + 1) ?? null;

    const mergedNames = new Set<string>();
    if (defaultRef !== null) {
      const merged = yield* run("scan", input.cwd, [
        "for-each-ref",
        "--format=%(refname:short)",
        `--merged=${defaultRef}`,
        "refs/heads",
      ]);
      if (merged.exitCode === 0) {
        for (const name of merged.stdout.split("\n")) if (name !== "") mergedNames.add(name);
      }
    }
    const unmerged = branches.filter(
      (branch) => branch.name !== defaultName && !mergedNames.has(branch.name),
    );
    const squashSinceMs =
      (yield* Clock.currentTimeMillis) - (SQUASH_WINDOW_DAYS + SQUASH_LAG_DAYS) * DAY_MS;

    // The listing has no head sha, so a listed merged pull request earns the exact lookup that
    // proves it merged this branch's current head.
    const readPullRequests = listPullRequests(input).pipe(
      Effect.flatMap((byBranch) =>
        Effect.forEach(
          defaultName === null
            ? []
            : unmerged.filter((branch) => byBranch.get(branch.name)?.state === "merged"),
          (branch) =>
            lookupPullRequest(input.cwd, branch.name).pipe(
              Effect.map((pr) =>
                storageCleanupPullRequestMerged(pr, {
                  branch: branch.name,
                  defaultBranch: defaultName ?? "",
                  headSha: branch.sha,
                  integrated: false,
                })
                  ? branch.name
                  : null,
              ),
            ),
          { concurrency: GIT_CONCURRENCY },
        ).pipe(Effect.map((names) => ({ byBranch, mergedViaPr: new Set(names) }))),
      ),
    );

    const [squashed, pullRequestFacts, unpushedGraph, changedFiles] = yield* Effect.all(
      [
        defaultRef === null
          ? Effect.succeed(new Set<string>())
          : findSquashed(
              input.cwd,
              defaultRef,
              unmerged.filter(
                (branch) => Date.parse(branch.lastCommit?.committedAt ?? "") >= squashSinceMs,
              ),
            ),
        readPullRequests,
        readUnpushedGraph(input.cwd),
        Effect.forEach(
          listed,
          (worktree) => (worktree.missing ? Effect.succeed(0) : countChangedFiles(worktree.path)),
          { concurrency: GIT_CONCURRENCY },
        ),
      ],
      { concurrency: "unbounded" },
    );

    const branchFacts = new Map(
      yield* Effect.forEach(
        branches,
        (branch) =>
          Effect.gen(function* () {
            const isDefault = branch.name === defaultName;
            const unpushedCommits =
              unpushedGraph === null
                ? yield* countUnpushed(input.cwd, `refs/heads/${branch.name}`)
                : countReachable(unpushedGraph, branch.sha);
            const listedPr = isDefault ? undefined : pullRequestFacts.byBranch.get(branch.name);
            const merged =
              !isDefault &&
              (mergedNames.has(branch.name) ||
                pullRequestFacts.mergedViaPr.has(branch.name) ||
                squashed.has(branch.name));
            const pullRequest: RepoCleanupPullRequest | null =
              listedPr === undefined
                ? null
                : {
                    number: listedPr.number,
                    title: listedPr.title,
                    url: listedPr.url,
                    state: listedPr.state,
                  };
            return [branch.name, { isDefault, unpushedCommits, merged, pullRequest }] as const;
          }),
        { concurrency: GIT_CONCURRENCY },
      ),
    );

    const worktrees: RepoCleanupWorktree[] = yield* Effect.forEach(
      listed,
      (worktree, index) =>
        Effect.gen(function* () {
          const facts = worktree.branch === null ? undefined : branchFacts.get(worktree.branch);
          const branch =
            worktree.branch === null ? undefined : branches.find((b) => b.name === worktree.branch);
          const [unpushedCommits, lastCommit] = worktree.missing
            ? [facts?.unpushedCommits ?? 0, branch?.lastCommit ?? null]
            : yield* Effect.all(
                [
                  facts === undefined
                    ? countUnpushed(worktree.path, "HEAD")
                    : Effect.succeed(facts.unpushedCommits),
                  branch === undefined
                    ? readLastCommit(worktree.path)
                    : Effect.succeed(branch.lastCommit),
                ],
                { concurrency: "unbounded" },
              );
          return {
            path: worktree.path,
            isMain: index === 0,
            branch: worktree.branch,
            missing: worktree.missing,
            locked: worktree.locked,
            changedFiles: changedFiles[index] ?? 0,
            unpushedCommits,
            merged: facts?.merged ?? false,
            lastCommit,
            pullRequest: facts?.pullRequest ?? null,
            threads: index === 0 ? [] : (threads.byWorktree.get(path.resolve(worktree.path)) ?? []),
          };
        }),
      { concurrency: GIT_CONCURRENCY },
    );

    const branchRows: RepoCleanupBranch[] = branches.map((branch) => {
      const facts = branchFacts.get(branch.name)!;
      return {
        name: branch.name,
        isDefault: facts.isDefault,
        upstream: branch.upstream,
        upstreamGone: branch.upstreamGone,
        unpushedCommits: facts.unpushedCommits,
        merged: facts.merged,
        lastCommit: branch.lastCommit,
        worktreePath: branch.worktreePath,
        pullRequest: facts.pullRequest,
        threads: threads.byBranch.get(branch.name) ?? [],
      };
    });

    return { defaultBranch, worktrees, branches: branchRows };
  });

  const readLastCommit = (cwd: string) =>
    run("scan", cwd, ["log", "-1", "--format=%cI%x00%s"]).pipe(
      Effect.map((result): RepoCleanupCommit | null => {
        const [committedAt = "", subject = ""] = result.stdout.trimEnd().split("\0");
        return result.exitCode === 0 && committedAt !== "" ? { committedAt, subject } : null;
      }),
    );

  const measure: RepoCleanup["Service"]["measure"] = Effect.fn("RepoCleanup.measure")(
    function* (input) {
      yield* assertKnownWorkspace("measure", input.cwd);
      const listed = yield* listWorktrees("measure", input.cwd);
      const target = yield* canonicalize(input.worktreePath);
      const worktreePaths = yield* Effect.forEach(listed, (worktree) =>
        canonicalize(worktree.path),
      );
      // Only a worktree of this repository is walked, never an arbitrary folder.
      if (!worktreePaths.includes(target)) {
        return yield* fail(
          "measure",
          input.cwd,
          "The folder is not a worktree of this repository.",
        );
      }
      const bytes = yield* Effect.tryPromise({
        try: (signal) => measureFolder(target, signal),
        catch: (cause) => fail("measure", input.cwd, String(cause)),
      }).pipe(
        Effect.timeoutOrElse({
          duration: MEASURE_TIMEOUT_MS,
          orElse: () => Effect.succeed(null),
        }),
      );
      return { bytes };
    },
  );

  const deleteBranch: RepoCleanup["Service"]["deleteBranch"] = Effect.fn(
    "RepoCleanup.deleteBranch",
  )(function* (input) {
    yield* assertKnownWorkspace("deleteBranch", input.cwd);
    yield* git
      .deleteLocalBranch({ cwd: input.cwd, refName: input.branch, force: input.force })
      .pipe(Effect.mapError((cause) => fail("deleteBranch", input.cwd, cause.detail)));
  });

  return RepoCleanup.of({ scan, measure, deleteBranch });
});

export const layer = Layer.effect(RepoCleanup, make);
