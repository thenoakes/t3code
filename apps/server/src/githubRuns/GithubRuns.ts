// Fork: the GitHub tab's view of a checkout's Actions runs, polled only while a client watches.
import {
  GithubRunsError,
  type GithubRunJobLogInput,
  type GithubRunJobLogResult,
  type GithubRunJobsInput,
  type GithubRunJobsResult,
  type GithubRunRerunInput,
  type GithubRunsInput,
  type GithubRunsState,
} from "@t3tools/contracts/githubRuns";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Layer from "effect/Layer";
import * as PubSub from "effect/PubSub";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";

import * as BuiltInDrivers from "../sourceControl/builtInDrivers.ts";
import * as SourceControlProviderRegistry from "../sourceControl/SourceControlProviderRegistry.ts";
import * as KnownWorkspaces from "../workspace/KnownWorkspaces.ts";

const ACTIVE_INTERVAL_MS = 10_000;
const IDLE_INTERVAL_MS = 30_000;
const FAILED_INTERVAL_MS = 60_000;
/** GitHub's list takes a few seconds to show a re-run, so a refresh keeps the quick pace a while. */
const QUICK_AFTER_REFRESH_MS = 60_000;

export class GithubRuns extends Context.Service<
  GithubRuns,
  {
    /** The current state, then each change. A failed read is part of the state. */
    readonly watch: (input: GithubRunsInput) => Stream.Stream<GithubRunsState>;
    /** Makes every watch read again now. */
    readonly refresh: Effect.Effect<void>;
    readonly jobs: (
      input: GithubRunJobsInput,
    ) => Effect.Effect<GithubRunJobsResult, GithubRunsError>;
    readonly jobLog: (
      input: GithubRunJobLogInput,
    ) => Effect.Effect<GithubRunJobLogResult, GithubRunsError>;
    readonly rerun: (input: GithubRunRerunInput) => Effect.Effect<void, GithubRunsError>;
  }
>()("t3/githubRuns/GithubRuns") {}

const UNSUPPORTED: GithubRunsState = { supported: false, repository: null, runs: [], error: null };

const make = Effect.gen(function* () {
  const registry = yield* SourceControlProviderRegistry.SourceControlProviderRegistry;
  const drivers = yield* BuiltInDrivers.SourceControlDrivers;
  const knownWorkspaces = yield* KnownWorkspaces.KnownWorkspaces;
  const refreshes = yield* PubSub.sliding<void>(1);

  /** Null when the checkout's remote is on a host without runs to show. */
  const resolve = Effect.fn("GithubRuns.resolve")(function* (operation: string, cwd: string) {
    const { context } = yield* knownWorkspaces.assertContains(cwd).pipe(
      Effect.andThen(registry.resolveHandle({ cwd })),
      Effect.mapError((cause) => new GithubRunsError({ operation, detail: cause.message })),
    );
    if (context === null) return null;
    const api = (yield* drivers.get(context.provider.kind))?.workflowRuns;
    return api === undefined ? null : { api, remoteUrl: context.remoteUrl };
  });

  const require = Effect.fnUntraced(function* (operation: string, cwd: string) {
    const target = yield* resolve(operation, cwd);
    if (target !== null) return target;
    return yield* new GithubRunsError({
      operation,
      detail: "This folder's remote is not on GitHub.",
    });
  });

  const read = Effect.fn("GithubRuns.read")(
    function* (cwd: string, previous: GithubRunsState | null) {
      const target = yield* resolve("list", cwd);
      if (target === null) return UNSUPPORTED;
      return yield* target.api.list({ remoteUrl: target.remoteUrl }).pipe(
        Effect.map((listed): GithubRunsState => ({ supported: true, error: null, ...listed })),
        Effect.catch((error) =>
          Effect.succeed<GithubRunsState>({
            supported: true,
            repository: previous?.repository ?? null,
            runs: previous?.runs ?? [],
            error: error.message,
          }),
        ),
      );
    },
    (effect, _cwd, previous) =>
      effect.pipe(
        Effect.catch((error) =>
          Effect.succeed<GithubRunsState>({ ...(previous ?? UNSUPPORTED), error: error.message }),
        ),
      ),
  );

  const intervalFor = (state: GithubRunsState, quick: boolean) => {
    if (state.error !== null) return FAILED_INTERVAL_MS;
    const active = state.runs.some((run) => run.status === "running" || run.status === "queued");
    return quick || active ? ACTIVE_INTERVAL_MS : IDLE_INTERVAL_MS;
  };

  const poll = Effect.fnUntraced(function* (
    cwd: string,
    emit: (state: GithubRunsState) => Effect.Effect<unknown>,
  ) {
    const refreshed = yield* PubSub.subscribe(refreshes);
    let previous: GithubRunsState | null = null;
    let quickUntil = 0;
    while (true) {
      const state: GithubRunsState = yield* read(cwd, previous);
      if (!Equal.equals(state, previous)) yield* emit(state);
      previous = state;
      const interval = intervalFor(state, (yield* Clock.currentTimeMillis) < quickUntil);
      const refresh = yield* PubSub.take(refreshed).pipe(
        Effect.as(true),
        Effect.timeoutOrElse({ duration: interval, orElse: () => Effect.succeed(false) }),
      );
      if (refresh) quickUntil = (yield* Clock.currentTimeMillis) + QUICK_AFTER_REFRESH_MS;
    }
  });

  const refresh = PubSub.publish(refreshes, undefined).pipe(Effect.asVoid);

  return GithubRuns.of({
    watch: ({ cwd }) =>
      Stream.callback<GithubRunsState>(
        (mailbox) => Effect.forkScoped(poll(cwd, (state) => Queue.offer(mailbox, state))),
        { bufferSize: 1, strategy: "sliding" },
      ),
    refresh,
    jobs: Effect.fn("GithubRuns.jobs")(function* ({ cwd, runId, attempt }) {
      const { api, remoteUrl } = yield* require("jobs", cwd);
      return { jobs: yield* api.jobs({ remoteUrl, runId, attempt }) };
    }),
    jobLog: Effect.fn("GithubRuns.jobLog")(function* ({ cwd, jobId }) {
      const { api, remoteUrl } = yield* require("jobLog", cwd);
      return { excerpt: yield* api.jobLogExcerpt({ remoteUrl, jobId }) };
    }),
    rerun: Effect.fn("GithubRuns.rerun")(function* ({ cwd, runId, failedOnly }) {
      const { api, remoteUrl } = yield* require("rerun", cwd);
      yield* api.rerun({ remoteUrl, runId, failedOnly });
      yield* refresh;
    }),
  });
});

export const layer = Layer.effect(GithubRuns, make);
