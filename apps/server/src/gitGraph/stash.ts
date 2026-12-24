// Fork: the Git graph's stashes, listed, applied or popped, moved to a new worktree, dropped and
// restored. Each is addressed by its commit, since stash@{n} shifts as others come and go.
import * as Effect from "effect/Effect";

import type { GitGraphStash } from "@t3tools/contracts/gitGraph";

import type { GitGraph, GitGraphWriter } from "./GitGraph.ts";
import { LARGE_OUTPUT_BYTES, type Runner, SMALL_OUTPUT_BYTES, stdoutLines } from "./runner.ts";

const failureDetail = (stderr: string, fallback: string) =>
  stderr.replace(/^(?:fatal|error): /, "").trim() || fallback;

const FIELD = "\u001f";

// `git stash list` subjects read "WIP on <branch>: <sha> <subject>" or "On <branch>: <message>".
export function parseStashList(stdout: string): GitGraphStash[] {
  return stdout.split("\0").flatMap((record) => {
    const [hash, parents, createdAt, ...rest] = record.replace(/^\n/, "").split(FIELD);
    const [base, indexHash, untrackedHash] = (parents ?? "").split(" ");
    if (!hash || !base || !indexHash || createdAt === undefined) return [];
    const subject = rest.join(FIELD);
    const match = /^(WIP on|On) (.+?): (.*)$/s.exec(subject);
    const branch = match?.[2] ?? null;
    // A stash without a message keeps git's "WIP on <sha> <subject>", so it can't pass for a commit.
    const message = match ? (match[1] === "WIP on" ? `WIP on ${match[3]}` : match[3]!) : subject;
    return [
      {
        hash,
        base,
        indexHash,
        untrackedHash: untrackedHash ?? null,
        branch: branch === "(no branch)" ? null : branch,
        message,
        createdAt,
      },
    ];
  });
}

/** Paths in NUL-separated `git status --porcelain=v1 -z` output, both sides of a rename. */
function statusPaths(stdout: string): string[] {
  const entries = stdout.split("\0");
  const paths: string[] = [];
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index]!;
    if (entry.length < 4) continue;
    paths.push(entry.slice(3));
    if (entry[0] === "R" || entry[0] === "C") paths.push(entries[++index] ?? "");
  }
  return paths;
}

export const makeStash = (
  { fail, assertKnownWorkspace, run }: Runner,
  writer: GitGraphWriter["Service"],
): Pick<
  GitGraph["Service"],
  "stashes" | "applyStash" | "stashToWorktree" | "dropStash" | "restoreStash"
> => {
  const git = (operation: string, cwd: string, args: ReadonlyArray<string>) =>
    run(operation, cwd, args, LARGE_OUTPUT_BYTES);

  const list = Effect.fn("GitGraph.listStashes")(function* (operation: string, cwd: string) {
    const result = yield* git(operation, cwd, [
      "stash",
      "list",
      "-z",
      `--format=%H${FIELD}%P${FIELD}%cI${FIELD}%gs`,
    ]);
    if (result.exitCode !== 0) {
      return yield* fail(operation, cwd, failureDetail(result.stderr, "git stash list failed."));
    }
    return parseStashList(result.stdout);
  });

  /** The stash with `hash` and its current stash@{n} name. */
  const find = Effect.fn("GitGraph.findStash")(function* (
    operation: string,
    cwd: string,
    hash: string,
  ) {
    const stashes = yield* list(operation, cwd);
    const index = stashes.findIndex((stash) => stash.hash === hash);
    if (index < 0) return yield* fail(operation, cwd, "That stash is no longer there.");
    return { stash: stashes[index]!, ref: `stash@{${index}}` };
  });

  const lines = Effect.fn("GitGraph.lines")(function* (
    operation: string,
    cwd: string,
    args: ReadonlyArray<string>,
  ) {
    const result = yield* git(operation, cwd, args);
    if (result.exitCode !== 0) {
      return yield* fail(operation, cwd, failureDetail(result.stderr, "git failed."));
    }
    return result.stdout.split("\0").filter((line) => line !== "");
  });

  // Applying over uncommitted changes to the same files would merge into them or be refused
  // part way, so it is refused up front.
  const clashes = Effect.fn("GitGraph.stashClashes")(function* (
    operation: string,
    cwd: string,
    stash: GitGraphStash,
  ) {
    const status = yield* git(operation, cwd, [
      "--no-optional-locks",
      "status",
      "--porcelain=v1",
      "-z",
      "--untracked-files=all",
    ]);
    if (status.exitCode !== 0) {
      return yield* fail(operation, cwd, failureDetail(status.stderr, "git status failed."));
    }
    const changed = new Set(statusPaths(status.stdout));
    if (changed.size === 0) return [];
    const touched = [
      ...(yield* lines(operation, cwd, ["diff", "--name-only", "-z", stash.base, stash.hash])),
      ...(yield* lines(operation, cwd, ["diff", "--name-only", "-z", stash.base, stash.indexHash])),
      ...(stash.untrackedHash
        ? yield* lines(operation, cwd, ["ls-tree", "-r", "-z", "--name-only", stash.untrackedHash])
        : []),
    ];
    return [...new Set(touched.filter((path) => changed.has(path)))].toSorted();
  });

  /** Applies with the staged changes restaged, or unstaged when the index cannot take them. */
  const apply = Effect.fn("GitGraph.apply")(function* (
    operation: string,
    cwd: string,
    revision: string,
  ) {
    const staged = yield* run(
      operation,
      cwd,
      ["stash", "apply", "--index", revision],
      SMALL_OUTPUT_BYTES,
    );
    if (staged.exitCode === 0) return "applied" as const;
    const output = `${staged.stdout}\n${staged.stderr}`;
    if (/^CONFLICT/m.test(output)) return "conflicts" as const;
    // `--index` refuses before touching anything when the staged changes no longer apply.
    const unstaged = yield* run(operation, cwd, ["stash", "apply", revision], SMALL_OUTPUT_BYTES);
    if (unstaged.exitCode === 0) return "applied" as const;
    if (/^CONFLICT/m.test(`${unstaged.stdout}\n${unstaged.stderr}`)) return "conflicts" as const;
    return yield* fail(operation, cwd, failureDetail(unstaged.stderr, "git stash apply failed."));
  });

  const drop = Effect.fn("GitGraph.drop")(function* (operation: string, cwd: string, hash: string) {
    // Found again just before dropping, since another stash may have shifted it.
    const { ref } = yield* find(operation, cwd, hash);
    const result = yield* run(operation, cwd, ["stash", "drop", ref], SMALL_OUTPUT_BYTES);
    if (result.exitCode !== 0) {
      return yield* fail(operation, cwd, failureDetail(result.stderr, "git stash drop failed."));
    }
  });

  const stashes: GitGraph["Service"]["stashes"] = Effect.fn("GitGraph.stashes")(function* (input) {
    yield* assertKnownWorkspace("stashes", input.cwd);
    return { stashes: yield* list("stashes", input.cwd) };
  });

  const applyStash: GitGraph["Service"]["applyStash"] = Effect.fn("GitGraph.applyStash")(
    function* (input) {
      yield* assertKnownWorkspace("applyStash", input.cwd);
      const { stash } = yield* find("applyStash", input.cwd, input.hash);
      const clashing = yield* clashes("applyStash", input.cwd, stash);
      if (clashing.length > 0) return { outcome: "clash" as const, clashes: clashing };
      const outcome = yield* apply("applyStash", input.cwd, stash.hash).pipe(
        Effect.ensuring(writer.invalidateStatus(input.cwd)),
      );
      if (outcome === "applied" && input.drop) yield* drop("applyStash", input.cwd, stash.hash);
      return { outcome, clashes: [] };
    },
  );

  const stashToWorktree: GitGraph["Service"]["stashToWorktree"] = Effect.fn(
    "GitGraph.stashToWorktree",
  )(function* (input) {
    yield* assertKnownWorkspace("stashToWorktree", input.cwd);
    const { stash } = yield* find("stashToWorktree", input.cwd, input.hash);
    const branch = `stash-${stash.hash.slice(0, 7)}`;
    const { worktree } = yield* writer
      .createWorktree({ cwd: input.cwd, refName: stash.base, newRefName: branch, path: null })
      .pipe(Effect.mapError((cause) => fail("stashToWorktree", input.cwd, cause.detail)));
    // A fresh checkout of the base has nothing to clash with or conflict over.
    yield* apply("stashToWorktree", worktree.path, stash.hash);
    return { worktreePath: worktree.path, branch };
  });

  const dropStash: GitGraph["Service"]["dropStash"] = Effect.fn("GitGraph.dropStash")(
    function* (input) {
      yield* assertKnownWorkspace("dropStash", input.cwd);
      const reflog = yield* git("dropStash", input.cwd, ["stash", "list", "--format=%H%x00%gs"]);
      const message =
        stdoutLines(reflog.stdout)
          .map((line) => line.split("\0"))
          .find(([hash]) => hash === input.hash)?.[1] ?? "";
      yield* drop("dropStash", input.cwd, input.hash);
      return { message };
    },
  );

  const restoreStash: GitGraph["Service"]["restoreStash"] = Effect.fn("GitGraph.restoreStash")(
    function* (input) {
      yield* assertKnownWorkspace("restoreStash", input.cwd);
      const result = yield* run(
        "restoreStash",
        input.cwd,
        ["stash", "store", "--message", input.message, input.hash],
        SMALL_OUTPUT_BYTES,
      );
      if (result.exitCode !== 0) {
        return yield* fail(
          "restoreStash",
          input.cwd,
          failureDetail(result.stderr, "git stash store failed."),
        );
      }
    },
  );

  return { stashes, applyStash, stashToWorktree, dropStash, restoreStash };
};
