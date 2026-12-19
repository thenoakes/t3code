// Fork: the Git graph's branches and tags (made, renamed, deleted) and resets of the checkout.
import * as Effect from "effect/Effect";

import type { GitGraph } from "./GitGraph.ts";
import { type Runner, SMALL_OUTPUT_BYTES } from "./runner.ts";

const failureDetail = (stderr: string, fallback: string) =>
  stderr.replace(/^fatal: /, "").trim() || fallback;

export const makeRefs = ({
  fail,
  assertKnownWorkspace,
  run,
}: Runner): Pick<
  GitGraph["Service"],
  "createRef" | "renameBranch" | "deleteRef" | "resetPreview" | "reset"
> => {
  const git = (operation: string, cwd: string, args: ReadonlyArray<string>) =>
    run(operation, cwd, args, SMALL_OUTPUT_BYTES);

  const namespaceOf = (kind: "branch" | "tag") =>
    kind === "branch" ? "refs/heads/" : "refs/tags/";

  const assertValidName = Effect.fn("GitGraph.assertValidName")(function* (
    operation: string,
    cwd: string,
    kind: "branch" | "tag",
    name: string,
  ) {
    const valid = yield* git(operation, cwd, ["check-ref-format", `${namespaceOf(kind)}${name}`]);
    // A leading dash would reach Git as an option.
    if (name.startsWith("-") || valid.exitCode !== 0) {
      return yield* fail(operation, cwd, `"${name}" is not a valid ${kind} name.`);
    }
  });

  const count = Effect.fn("GitGraph.count")(function* (
    operation: string,
    cwd: string,
    args: ReadonlyArray<string>,
  ) {
    const result = yield* git(operation, cwd, ["rev-list", "--count", ...args]);
    if (result.exitCode !== 0) {
      return yield* fail(operation, cwd, failureDetail(result.stderr, "git rev-list failed."));
    }
    return Number.parseInt(result.stdout.trim(), 10) || 0;
  });

  const createRef: GitGraph["Service"]["createRef"] = Effect.fn("GitGraph.createRef")(
    function* (input) {
      yield* assertKnownWorkspace("createRef", input.cwd);
      const name = input.name.trim();
      yield* assertValidName("createRef", input.cwd, input.kind, name);
      const result = yield* git(
        "createRef",
        input.cwd,
        input.kind === "branch" ? ["branch", name, input.target] : ["tag", name, input.target],
      );
      if (result.exitCode !== 0) {
        return yield* fail(
          "createRef",
          input.cwd,
          failureDetail(result.stderr, `git ${input.kind} failed.`),
        );
      }
    },
  );

  const renameBranch: GitGraph["Service"]["renameBranch"] = Effect.fn("GitGraph.renameBranch")(
    function* (input) {
      yield* assertKnownWorkspace("renameBranch", input.cwd);
      const to = input.to.trim();
      yield* assertValidName("renameBranch", input.cwd, "branch", input.from);
      yield* assertValidName("renameBranch", input.cwd, "branch", to);
      const result = yield* git("renameBranch", input.cwd, ["branch", "-m", input.from, to]);
      if (result.exitCode !== 0) {
        return yield* fail(
          "renameBranch",
          input.cwd,
          failureDetail(result.stderr, "git branch -m failed."),
        );
      }
    },
  );

  const deleteRef: GitGraph["Service"]["deleteRef"] = Effect.fn("GitGraph.deleteRef")(
    function* (input) {
      const { cwd, kind, name } = input;
      yield* assertKnownWorkspace("deleteRef", cwd);
      yield* assertValidName("deleteRef", cwd, kind, name);
      const ref = `${namespaceOf(kind)}${name}`;
      const resolved = yield* git("deleteRef", cwd, ["rev-parse", "--verify", "--quiet", ref]);
      if (resolved.exitCode !== 0) {
        return yield* fail("deleteRef", cwd, `There is no ${kind} named "${name}".`);
      }
      const target = resolved.stdout.trim();
      // Deleting a branch deletes its reflog too, so commits only it reaches are asked about first.
      const unreferenced = yield* count("deleteRef", cwd, [
        `${ref}^{commit}`,
        "--not",
        ...(kind === "branch" ? [`--exclude=${name}`] : []),
        "--branches",
        ...(kind === "tag" ? [`--exclude=${name}`] : []),
        "--tags",
        "--remotes",
        "HEAD",
      ]);
      if (unreferenced > 0 && !input.force) return { deleted: false, target, unreferenced };
      const result = yield* git(
        "deleteRef",
        cwd,
        kind === "branch" ? ["branch", "-D", name] : ["tag", "-d", name],
      );
      if (result.exitCode !== 0) {
        return yield* fail("deleteRef", cwd, failureDetail(result.stderr, `git ${kind} failed.`));
      }
      return { deleted: true, target, unreferenced };
    },
  );

  const resetPreview: GitGraph["Service"]["resetPreview"] = Effect.fn("GitGraph.resetPreview")(
    function* ({ cwd, target }) {
      yield* assertKnownWorkspace("resetPreview", cwd);
      const [head, symbolic, upstream, diff] = yield* Effect.all(
        [
          git("resetPreview", cwd, ["rev-parse", "--verify", "HEAD"]),
          git("resetPreview", cwd, ["symbolic-ref", "--quiet", "--short", "HEAD"]),
          git("resetPreview", cwd, ["rev-parse", "--verify", "--quiet", "@{u}"]),
          git("resetPreview", cwd, ["diff", "HEAD", "--shortstat"]),
        ],
        { concurrency: "unbounded" },
      );
      if (head.exitCode !== 0) {
        return yield* fail("resetPreview", cwd, "The checkout has no commit to reset from.");
      }
      const branch = symbolic.exitCode === 0 ? symbolic.stdout.trim() : null;
      const leftBehind = ["HEAD", `^${target}`];
      const [leftBehindCount, unreferenced, notPushed] = yield* Effect.all(
        [
          count("resetPreview", cwd, leftBehind),
          count("resetPreview", cwd, [
            ...leftBehind,
            "--not",
            ...(branch === null ? [] : [`--exclude=${branch}`]),
            "--branches",
            "--tags",
            "--remotes",
          ]),
          upstream.exitCode === 0
            ? count("resetPreview", cwd, [...leftBehind, `^${upstream.stdout.trim()}`])
            : Effect.succeed(null),
        ],
        { concurrency: "unbounded" },
      );
      return {
        head: head.stdout.trim(),
        branch,
        leftBehind: leftBehindCount,
        unreferenced,
        pushed: notPushed === null ? 0 : leftBehindCount - notPushed,
        changedFiles: Number.parseInt(/(\d+) files? changed/.exec(diff.stdout)?.[1] ?? "0", 10),
      };
    },
  );

  const reset: GitGraph["Service"]["reset"] = Effect.fn("GitGraph.reset")(function* (input) {
    yield* assertKnownWorkspace("reset", input.cwd);
    const head = yield* git("reset", input.cwd, ["rev-parse", "--verify", "HEAD"]);
    if (head.stdout.trim() !== input.expectedHead) {
      return yield* fail(
        "reset",
        input.cwd,
        "The checkout moved since this reset was set up. Try it again.",
      );
    }
    const result = yield* git("reset", input.cwd, [
      "reset",
      "--quiet",
      `--${input.mode}`,
      input.target,
    ]);
    if (result.exitCode !== 0) {
      return yield* fail("reset", input.cwd, failureDetail(result.stderr, "git reset failed."));
    }
  });

  return { createRef, renameBranch, deleteRef, resetPreview, reset };
};
