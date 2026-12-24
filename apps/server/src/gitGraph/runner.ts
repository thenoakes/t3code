// Fork: how the Git graph runs Git in a thread's checkout, and the checks every operation shares.
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";

import { GitGraphError } from "@t3tools/contracts/gitGraph";

import * as ServerConfig from "../config.ts";
import * as GitVcsDriver from "../vcs/GitVcsDriver.ts";
import * as KnownWorkspaces from "../workspace/KnownWorkspaces.ts";
import { remoteFailureDetail } from "./parse.ts";

export const SMALL_OUTPUT_BYTES = 64 * 1024;
export const LARGE_OUTPUT_BYTES = 4 * 1024 * 1024;
// Remote commands fail rather than wait on a credential prompt nobody can answer.
const REMOTE_ENV = { GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", LANGUAGE: "C" };

export const stdoutLines = (stdout: string) =>
  stdout.split("\n").filter((line) => line.trim() !== "");

export const makeRunner = Effect.gen(function* () {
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

  return { git, fileSystem, path, fail, assertKnownWorkspace, run, runRemote, hasHead };
});

export type Runner = Effect.Success<typeof makeRunner>;
