// Fork: what the Nexus wordmark popover shows about this build, and its Update button. A packaged
// build records the checkout it came from (scripts/build-desktop-artifact.ts); staleness is the
// commits on that checkout's nexus branch, or on origin/nexus, the build lacks. Update fast-forwards
// nexus, thin and main from their remotes, then runs fork/install-mac.sh there.
import type { NexusBuildStatus, NexusBuildUpdateUnavailable } from "@t3tools/contracts";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import * as DesktopEnvironment from "../app/DesktopEnvironment.ts";
import * as DesktopShellEnvironment from "../shell/DesktopShellEnvironment.ts";

const NEXUS_BRANCH = "nexus";
const PENDING_LIMIT = 5;
const FETCH_INTERVAL_MS = 10 * 60_000;

const BuildMetadata = Schema.Struct({
  t3codeCommitHash: Schema.optional(Schema.String),
  nexusSourceRoot: Schema.optional(Schema.String),
  nexusBuiltAt: Schema.optional(Schema.String),
});
const decodeBuildMetadata = Schema.decodeUnknownEffect(Schema.fromJsonString(BuildMetadata));

export class NexusBuild extends Context.Service<
  NexusBuild,
  {
    readonly status: Effect.Effect<NexusBuildStatus>;
    readonly update: Effect.Effect<NexusBuildStatus>;
  }
>()("@t3tools/desktop/fork/NexusBuild") {}

const make = Effect.gen(function* () {
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  const fs = yield* FileSystem.FileSystem;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const shellEnvironment = yield* DesktopShellEnvironment.DesktopShellEnvironment;
  const updating = yield* Ref.make(false);
  const lastError = yield* Ref.make<string | null>(null);
  const lastFetchedAt = yield* Ref.make(0);
  const logPath = environment.path.join(environment.homeDirectory, "Library/Logs/Nexus/build.log");

  const output = (command: string, args: ReadonlyArray<string>, cwd: string) =>
    Effect.scoped(
      Effect.gen(function* () {
        const handle = yield* spawner.spawn(
          ChildProcess.make(command, args, { cwd, stdin: "ignore", stderr: "ignore" }),
        );
        const [stdout, exitCode] = yield* Effect.all(
          [handle.stdout.pipe(Stream.decodeText(), Stream.mkString), handle.exitCode],
          { concurrency: "unbounded" },
        );
        if (exitCode !== 0) return yield* Effect.fail(`${command} exited with ${exitCode}`);
        return stdout.trim();
      }),
    ).pipe(Effect.option);
  const git = (root: string, ...args: ReadonlyArray<string>) => output("git", args, root);

  const packagedMetadata = yield* (
    environment.isPackaged
      ? fs
          .readFileString(environment.path.join(environment.appRoot, "package.json"))
          .pipe(Effect.flatMap(decodeBuildMetadata), Effect.option)
      : Effect.succeedNone
  ).pipe(Effect.cached);

  const build = Effect.gen(function* () {
    if (!environment.isPackaged) {
      const head = yield* git(environment.rootDir, "rev-parse", "--short=12", "HEAD");
      return {
        commit: Option.getOrNull(head),
        builtAt: null,
        sourceRoot: environment.rootDir,
      };
    }
    const metadata = Option.getOrUndefined(yield* packagedMetadata);
    return {
      commit: metadata?.t3codeCommitHash ?? null,
      builtAt: metadata?.nexusBuiltAt ?? null,
      sourceRoot: metadata?.nexusSourceRoot ?? null,
    };
  });

  const status = Effect.gen(function* () {
    const { commit, builtAt, sourceRoot } = yield* build;
    const base = {
      version: environment.appVersion,
      commit,
      builtAt,
      sourceRoot,
      updating: yield* Ref.get(updating),
      lastError: yield* Ref.get(lastError),
    };
    const branch =
      sourceRoot === null
        ? Option.none<string>()
        : yield* git(sourceRoot, "rev-parse", "--abbrev-ref", "HEAD");
    if (sourceRoot === null || Option.isNone(branch)) {
      return {
        ...base,
        behind: null,
        pending: [],
        updateUnavailable: environment.isPackaged ? "no-source" : "development",
      } satisfies NexusBuildStatus;
    }
    const now = yield* Clock.currentTimeMillis;
    if (now - (yield* Ref.get(lastFetchedAt)) > FETCH_INTERVAL_MS) {
      yield* Ref.set(lastFetchedAt, now);
      yield* git(sourceRoot, "fetch", "--quiet", "origin", NEXUS_BRANCH);
    }
    const range = ["--ignore-missing", NEXUS_BRANCH, `origin/${NEXUS_BRANCH}`, `^${commit}`];
    const behind =
      commit === null ? Option.none() : yield* git(sourceRoot, "rev-list", "--count", ...range);
    const log =
      commit === null
        ? Option.none()
        : yield* git(
            sourceRoot,
            "log",
            `--max-count=${PENDING_LIMIT}`,
            "--format=%h%x1f%s%x1f%an%x1f%aI%x1f%b%x1e",
            ...range,
          );
    const changes = yield* git(sourceRoot, "status", "--porcelain", "--untracked-files=no");
    const updateUnavailable: NexusBuildUpdateUnavailable | null = !environment.isPackaged
      ? "development"
      : branch.value !== NEXUS_BRANCH
        ? "not-on-nexus"
        : Option.getOrElse(changes, () => "") !== ""
          ? "uncommitted-changes"
          : null;
    return {
      ...base,
      behind: Option.match(behind, {
        onNone: () => null,
        onSome: (count) => Number.parseInt(count, 10),
      }),
      // Records end in \x1e, since a commit's body spans lines; fields are split by \x1f.
      pending: Option.getOrElse(log, () => "")
        .split("\u001e")
        .map((record) => record.trim())
        .filter((record) => record !== "")
        .map((record) => {
          const [hash = "", subject = "", author = "", date = "", body = ""] =
            record.split("\u001f");
          return { hash, subject, author, date, body: body.trim() };
        }),
      updateUnavailable,
    } satisfies NexusBuildStatus;
  });

  const runInstall = Effect.fn("NexusBuild.runInstall")(
    function* (sourceRoot: string) {
      yield* shellEnvironment.awaitDiscovery;
      // main and thin only feed the upstream sync, so a remote or branch that is missing is skipped.
      yield* git(sourceRoot, "fetch", "--quiet", "upstream", "main:main");
      yield* git(sourceRoot, "fetch", "--quiet", "origin", "thin:thin");
      yield* git(sourceRoot, "fetch", "--quiet", "origin", NEXUS_BRANCH);
      yield* Ref.set(lastFetchedAt, yield* Clock.currentTimeMillis);
      const pulled = yield* git(
        sourceRoot,
        "merge",
        "--ff-only",
        "--quiet",
        `origin/${NEXUS_BRANCH}`,
      );
      if (Option.isNone(pulled)) {
        return yield* Ref.set(
          lastError,
          `The checkout's nexus branch has diverged from origin/${NEXUS_BRANCH}; merge or rebase it first.`,
        );
      }
      yield* fs.makeDirectory(environment.path.dirname(logPath), { recursive: true });
      const exitCode = yield* Effect.scoped(
        Effect.gen(function* () {
          const handle = yield* spawner.spawn(
            ChildProcess.make(
              "/bin/sh",
              ["-c", 'exec /bin/sh fork/install-mac.sh >"$NEXUS_BUILD_LOG" 2>&1'],
              {
                cwd: sourceRoot,
                env: { NEXUS_BUILD_LOG: logPath },
                extendEnv: true,
                stdin: "ignore",
                stdout: "ignore",
                stderr: "ignore",
              },
            ),
          );
          return yield* handle.exitCode;
        }),
      );
      if (exitCode !== 0) {
        const log = yield* fs.readFileString(logPath).pipe(Effect.orElseSucceed(() => ""));
        const lastLine = log
          .split("\n")
          .map((line) => line.trim())
          .findLast((line) => line !== "");
        yield* Ref.set(lastError, lastLine ?? `The build exited with ${exitCode}.`);
      }
    },
    Effect.catchCause(() => Ref.set(lastError, "The build could not start.")),
    Effect.ensuring(Ref.set(updating, false)),
  );

  const update = Effect.gen(function* () {
    const current = yield* status;
    if (current.updating || current.updateUnavailable !== null || current.sourceRoot === null) {
      return current;
    }
    yield* Ref.set(updating, true);
    yield* Ref.set(lastError, null);
    yield* Effect.forkDetach(runInstall(current.sourceRoot));
    return { ...current, updating: true, lastError: null };
  });

  return NexusBuild.of({
    status: status.pipe(Effect.withSpan("NexusBuild.status")),
    update: update.pipe(Effect.withSpan("NexusBuild.update")),
  });
});

export const layer = Layer.effect(NexusBuild, make);
