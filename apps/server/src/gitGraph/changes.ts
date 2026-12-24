// Fork: the Git graph's uncommitted changes, and committing or stashing them.
import * as Effect from "effect/Effect";

import type { ThreadId } from "@t3tools/contracts/baseSchemas";

import type { GitGraph, GitGraphWriter } from "./GitGraph.ts";
import { parseWorkingChanges } from "./parse.ts";
import { LARGE_OUTPUT_BYTES, type Runner, SMALL_OUTPUT_BYTES } from "./runner.ts";

export const makeChanges = (
  { git, fail, assertKnownWorkspace, run }: Runner,
  writer: GitGraphWriter["Service"],
): Pick<GitGraph["Service"], "workingChanges" | "commitChanges" | "stashChanges"> => {
  const workingChanges: GitGraph["Service"]["workingChanges"] = Effect.fn(
    "GitGraph.workingChanges",
  )(function* (input) {
    yield* assertKnownWorkspace("workingChanges", input.cwd);
    const result = yield* run(
      "workingChanges",
      input.cwd,
      ["--no-optional-locks", "status", "--porcelain=v1", "-z", "--untracked-files=normal"],
      LARGE_OUTPUT_BYTES,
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

  return { workingChanges, commitChanges, stashChanges };
};
