// Fork: the Nexus wordmark popover's build details. Staleness is the commits on the recorded
// checkout's nexus branch, or origin/nexus, that this build lacks. Update fast-forwards the branches
// and runs fork/install-mac.sh --no-swap, reading its output for progress; Restart installs it.
import type {
  NexusBuildPhase,
  NexusBuildStatus,
  NexusBuildUpdateUnavailable,
} from "@t3tools/contracts/forkNexusBuild";
import { NEXUS_VERSION } from "@t3tools/shared/forkBrand";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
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
const TAIL_LINES = 15;
const STAGED_PREFIX = "NEXUS_STAGED=";

// Lines fork/install-mac.sh and scripts/build-desktop-artifact.ts print as each phase starts.
const PHASE_MARKERS: ReadonlyArray<readonly [string, NexusBuildPhase]> = [
  ["[desktop-artifact] Building desktop/server/web", "compiling"],
  ["[desktop-artifact] Staging release app", "staging"],
  ["[desktop-artifact] Building mac/", "packaging"],
  ["Verifying the build...", "verifying"],
];

interface Progress {
  readonly phase: NexusBuildPhase;
  readonly startedAt: string;
  readonly phaseStartedAt: string;
  readonly tail: ReadonlyArray<string>;
  readonly stage: string | null;
}

type Failure = NonNullable<NexusBuildStatus["failure"]>;

const nowIso = Effect.map(DateTime.now, DateTime.formatIso);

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
    readonly restart: Effect.Effect<NexusBuildStatus>;
  }
>()("@t3tools/desktop/fork/NexusBuild") {}

const make = Effect.gen(function* () {
  const environment = yield* DesktopEnvironment.DesktopEnvironment;
  const fs = yield* FileSystem.FileSystem;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const shellEnvironment = yield* DesktopShellEnvironment.DesktopShellEnvironment;
  const progress = yield* Ref.make<Progress | null>(null);
  const failure = yield* Ref.make<Failure | null>(null);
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
    const current = yield* Ref.get(progress);
    const base = {
      version: environment.appVersion,
      nexusVersion: NEXUS_VERSION ?? null,
      commit,
      builtAt,
      sourceRoot,
      updating: current !== null,
      progress:
        current === null
          ? null
          : {
              phase: current.phase,
              startedAt: current.startedAt,
              phaseStartedAt: current.phaseStartedAt,
              tail: current.tail,
            },
      failure: yield* Ref.get(failure),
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
      : environment.platform !== "darwin"
        ? "unsupported-platform"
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

  const enterPhase = Effect.fn("NexusBuild.enterPhase")(function* (
    phase: NexusBuildPhase,
    stage?: string,
  ) {
    const now = yield* nowIso;
    yield* Ref.update(progress, (current) =>
      current === null
        ? null
        : { ...current, phase, phaseStartedAt: now, stage: stage ?? current.stage },
    );
  });

  const fail = Effect.fn("NexusBuild.fail")(function* (message: string) {
    const current = yield* Ref.get(progress);
    yield* Ref.set(failure, {
      phase: current?.phase ?? "fetching",
      message,
      tail: current?.tail ?? [],
    });
    yield* Ref.set(progress, null);
  });

  const onLine = Effect.fn("NexusBuild.onLine")(function* (line: string) {
    yield* fs
      .writeFileString(logPath, `${line}\n`, { flag: "a" })
      .pipe(Effect.orElseSucceed(() => undefined));
    const trimmed = line.trim();
    if (trimmed === "") return;
    if (trimmed.startsWith(STAGED_PREFIX)) {
      return yield* enterPhase("ready", trimmed.slice(STAGED_PREFIX.length));
    }
    yield* Ref.update(progress, (current) =>
      current === null ? null : { ...current, tail: [...current.tail, trimmed].slice(-TAIL_LINES) },
    );
    const marker = PHASE_MARKERS.find(([prefix]) => trimmed.includes(prefix));
    if (marker) yield* enterPhase(marker[1]);
  });

  /** Runs fork/install-mac.sh with its output merged, feeding each line to onLine. */
  const runScript = (sourceRoot: string, args: ReadonlyArray<string>) =>
    Effect.scoped(
      Effect.gen(function* () {
        const handle = yield* spawner.spawn(
          ChildProcess.make(
            "/bin/sh",
            ["-c", 'exec /bin/sh fork/install-mac.sh "$@" 2>&1', "install-mac", ...args],
            { cwd: sourceRoot, extendEnv: true, stdin: "ignore", stderr: "ignore" },
          ),
        );
        const [, exitCode] = yield* Effect.all(
          [
            handle.stdout.pipe(Stream.decodeText(), Stream.splitLines, Stream.runForEach(onLine)),
            handle.exitCode,
          ],
          { concurrency: "unbounded" },
        );
        return exitCode;
      }),
    );

  const lastTailLine = Effect.gen(function* () {
    return (yield* Ref.get(progress))?.tail.at(-1);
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
        return yield* fail(
          `The checkout's nexus branch has diverged from origin/${NEXUS_BRANCH}; merge or rebase it first.`,
        );
      }
      yield* fs.makeDirectory(environment.path.dirname(logPath), { recursive: true });
      yield* fs.writeFileString(logPath, "");
      yield* enterPhase("dependencies");
      const exitCode = yield* runScript(sourceRoot, ["--no-swap"]);
      const after = yield* Ref.get(progress);
      if (exitCode !== 0 || after?.phase !== "ready") {
        yield* fail((yield* lastTailLine) ?? `The build exited with ${exitCode}.`);
      }
    },
    Effect.catchCause(() => fail("The build could not start.")),
  );

  const update = Effect.gen(function* () {
    const current = yield* status;
    if (current.updating || current.updateUnavailable !== null || current.sourceRoot === null) {
      return current;
    }
    const now = yield* nowIso;
    yield* Ref.set(progress, {
      phase: "fetching",
      startedAt: now,
      phaseStartedAt: now,
      tail: [],
      stage: null,
    });
    yield* Ref.set(failure, null);
    yield* Effect.forkDetach(runInstall(current.sourceRoot));
    return yield* status;
  });

  const restart = Effect.gen(function* () {
    const { sourceRoot } = yield* build;
    const current = yield* Ref.get(progress);
    if (sourceRoot === null || current?.phase !== "ready" || current.stage === null) {
      return yield* status;
    }
    yield* Ref.set(failure, null);
    yield* enterPhase("restarting");
    const exitCode = yield* runScript(sourceRoot, ["--swap-staged", current.stage]).pipe(
      Effect.orElseSucceed(() => -1),
    );
    if (exitCode !== 0) {
      yield* Ref.set(failure, {
        phase: "restarting" as const,
        message: (yield* lastTailLine) ?? "The install helper could not start.",
        tail: (yield* Ref.get(progress))?.tail ?? [],
      });
      yield* enterPhase("ready");
    }
    return yield* status;
  });

  return NexusBuild.of({
    status: status.pipe(Effect.withSpan("NexusBuild.status")),
    update: update.pipe(Effect.withSpan("NexusBuild.update")),
    restart: restart.pipe(Effect.withSpan("NexusBuild.restart")),
  });
});

export const layer = Layer.effect(NexusBuild, make);
