// Fork: Nexus folder environments. Runs the user's login shell in a folder and at home, and gives
// agents and language servers in that folder what the folder changes, such as the PATH a version
// manager (mise, fnm, nvm) switches to there. The startup capture behind the server's own PATH runs
// once, outside any project, so without this every folder gets the home folder's versions.
import type { FolderEnvironmentState } from "@t3tools/contracts/folderEnvironment";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { listLoginShellCandidates } from "@t3tools/shared/shell";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Redacted from "effect/Redacted";

import * as ProcessRunner from "../processRunner.ts";
import * as ServerSettings from "../serverSettings.ts";
import {
  applyFolderEnvironmentDelta,
  buildFolderEnvironmentCommand,
  type FolderEnvironmentDelta,
  folderEnvironmentDelta,
  parseFolderEnvironment,
  volatileNames,
} from "./folderEnvironmentCapture.ts";

// Profiles can be slow; upstream's startup capture allows 5 s, and this runs off the startup path.
const CAPTURE_TIMEOUT = "10 seconds";
// The longest a thread's start waits for a folder's first capture; past it the thread starts
// without one and the capture finishes for the next.
const FIRST_CAPTURE_WAIT = "3 seconds";
// After this, the saved capture is still used, and a new one runs in the background.
const REFRESH_AFTER_MS = 5 * 60_000;
const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
const BASELINE_GAP = "1100 millis";

type Capture = Readonly<Record<string, string>>;

interface Entry {
  readonly state: FolderEnvironmentState;
  readonly delta: FolderEnvironmentDelta | null;
}

interface Slot {
  entry: Entry | null;
  inFlight: Deferred.Deferred<Entry> | null;
}

const EMPTY_STATE = { pathAdded: [], pathRemoved: [], variables: [] } as const;
const OFF: FolderEnvironmentState = { status: "off", ...EMPTY_STATE };
const NONE: Readonly<Record<string, Redacted.Redacted<string>>> = {};

export class FolderEnvironment extends Context.Service<
  FolderEnvironment,
  {
    /** The variables to add for an agent in `cwd`, waiting briefly for a first capture. */
    readonly forAgent: (
      cwd: string,
    ) => Effect.Effect<Readonly<Record<string, Redacted.Redacted<string>>>>;
    /** The same as plain values, for a process the server starts itself. */
    readonly forProcess: (cwd: string) => Effect.Effect<Readonly<Record<string, string>>>;
    readonly state: (input: { readonly cwd: string }) => Effect.Effect<FolderEnvironmentState>;
    readonly refresh: (input: { readonly cwd: string }) => Effect.Effect<FolderEnvironmentState>;
  }
>()("t3/folderEnvironment/FolderEnvironment") {}

const make = Effect.gen(function* () {
  const processRunner = yield* ProcessRunner.ProcessRunner;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const platform = yield* HostProcess.Platform;
  const hostEnvironment = yield* HostProcess.Environment;
  const layerScope = yield* Effect.scope;
  const slots = new Map<string, Slot>();
  let baseline: { readonly home: Capture; readonly volatile: ReadonlySet<string> } | null = null;

  const shell = listLoginShellCandidates(platform, hostEnvironment.SHELL)[0];
  const command =
    (platform === "darwin" || platform === "linux") && shell !== undefined
      ? buildFolderEnvironmentCommand(shell)
      : undefined;
  const home = hostEnvironment.HOME;

  const enabled = serverSettings.getSettings.pipe(
    Effect.map((settings) => settings.folderEnvironmentsEnabled),
    Effect.orElseSucceed(() => false),
  );

  const runShell = Effect.fn("FolderEnvironment.runShell")(function* (cwd: string) {
    const output = yield* processRunner
      .run({
        command: shell!,
        args: ["-ilc", command!],
        cwd,
        timeout: CAPTURE_TIMEOUT,
        timeoutBehavior: "timedOutResult",
        maxOutputBytes: MAX_OUTPUT_BYTES,
        outputMode: "truncate",
      })
      .pipe(
        Effect.map((result) =>
          result.timedOut
            ? ({ kind: "timedOut" } as const)
            : ({ kind: "output", environment: parseFolderEnvironment(result.stdout) } as const),
        ),
        Effect.catch((error) => Effect.succeed({ kind: "error", message: error.message } as const)),
      );
    if (output.kind !== "output") return output;
    return output.environment === undefined
      ? ({ kind: "error", message: "The shell printed no environment." } as const)
      : ({ kind: "ok", environment: output.environment } as const);
  });

  // Two home captures: variables that differ between them, such as session ids, are not the
  // folder's doing, and would otherwise change on every capture and restart agents for nothing.
  // They run apart, as values stamped with the time (mise's session) match when run together.
  const readBaseline = Effect.gen(function* () {
    if (baseline !== null) return { kind: "ok", baseline } as const;
    const first = yield* runShell(home!);
    if (first.kind !== "ok") return first;
    yield* Effect.sleep(BASELINE_GAP);
    const second = yield* runShell(home!);
    if (second.kind !== "ok") return second;
    baseline = {
      home: first.environment,
      volatile: volatileNames(first.environment, second.environment),
    };
    return { kind: "ok", baseline } as const;
  });

  const capture = Effect.fn("FolderEnvironment.capture")(function* (cwd: string) {
    const capturedAt = yield* Clock.currentTimeMillis;
    if (command === undefined || home === undefined) {
      const state: FolderEnvironmentState = { status: "unsupported", capturedAt, ...EMPTY_STATE };
      return { state, delta: null } satisfies Entry;
    }
    const [base, folder] = yield* Effect.all([readBaseline, runShell(cwd)], { concurrency: 2 });
    if (base.kind !== "ok" || folder.kind !== "ok") {
      const failure = base.kind !== "ok" ? base : folder;
      const state: FolderEnvironmentState =
        failure.kind === "error"
          ? { status: "failed", capturedAt, ...EMPTY_STATE, message: failure.message }
          : { status: "timedOut", capturedAt, ...EMPTY_STATE };
      return { state, delta: null } satisfies Entry;
    }
    const delta = folderEnvironmentDelta({
      home: base.baseline.home,
      folder: folder.environment,
      volatile: base.baseline.volatile,
    });
    return {
      state: {
        status: "ready",
        capturedAt,
        pathAdded: delta.pathAdded,
        pathRemoved: delta.pathRemoved,
        variables: Object.keys(delta.variables),
      },
      delta,
    } satisfies Entry;
  });

  const slotFor = (cwd: string) => {
    let slot = slots.get(cwd);
    if (slot === undefined) {
      slot = { entry: null, inFlight: null };
      slots.set(cwd, slot);
    }
    return slot;
  };

  /** The capture running for `cwd`, starting one if none is. */
  const start = Effect.fn("FolderEnvironment.start")(function* (cwd: string) {
    const slot = slotFor(cwd);
    if (slot.inFlight !== null) return slot.inFlight;
    const done = yield* Deferred.make<Entry>();
    slot.inFlight = done;
    yield* capture(cwd).pipe(
      // A failed refresh shows as failed but keeps the last good changes in use, rather than
      // dropping the folder's setup from agents.
      Effect.map((entry) => ({ ...entry, delta: entry.delta ?? slot.entry?.delta ?? null })),
      Effect.tap((entry) =>
        Effect.sync(() => {
          slot.entry = entry;
          slot.inFlight = null;
        }),
      ),
      Effect.flatMap((entry) => Deferred.succeed(done, entry)),
      Effect.forkIn(layerScope),
    );
    return done;
  });

  /** The saved capture, refreshed in the background once old; undefined before the first. */
  const current = Effect.fn("FolderEnvironment.current")(function* (cwd: string) {
    const slot = slotFor(cwd);
    if (slot.entry === null) return undefined;
    const now = yield* Clock.currentTimeMillis;
    if (now - (slot.entry.state.capturedAt ?? 0) > REFRESH_AFTER_MS) yield* start(cwd);
    return slot.entry;
  });

  const environmentOf = (entry: Entry | undefined) =>
    entry?.delta == null ? {} : applyFolderEnvironmentDelta(entry.delta, hostEnvironment.PATH);

  const forProcess = Effect.fn("FolderEnvironment.forProcess")(function* (cwd: string) {
    if (!(yield* enabled)) return {};
    const saved = yield* current(cwd);
    if (saved !== undefined) return environmentOf(saved);
    const entry = yield* start(cwd).pipe(
      Effect.flatMap(Deferred.await),
      Effect.timeoutOption(FIRST_CAPTURE_WAIT),
    );
    return entry._tag === "Some" ? environmentOf(entry.value) : {};
  });

  const forAgent = Effect.fn("FolderEnvironment.forAgent")(function* (cwd: string) {
    const environment = yield* forProcess(cwd);
    const names = Object.keys(environment);
    if (names.length === 0) return NONE;
    return Object.fromEntries(names.map((name) => [name, Redacted.make(environment[name]!)]));
  });

  const state = Effect.fn("FolderEnvironment.state")(function* (input: { readonly cwd: string }) {
    if (!(yield* enabled)) return OFF;
    const saved = yield* current(input.cwd);
    if (saved !== undefined) return saved.state;
    return (yield* start(input.cwd).pipe(Effect.flatMap(Deferred.await))).state;
  });

  const refresh = Effect.fn("FolderEnvironment.refresh")(function* (input: {
    readonly cwd: string;
  }) {
    if (!(yield* enabled)) return OFF;
    // A refresh asked for by the user also re-reads home, in case the profile itself changed.
    baseline = null;
    return (yield* start(input.cwd).pipe(Effect.flatMap(Deferred.await))).state;
  });

  return FolderEnvironment.of({ forAgent, forProcess, state, refresh });
});

export const layer = Layer.effect(FolderEnvironment, make);
