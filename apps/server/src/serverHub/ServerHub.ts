// Fork: the Server hub feature. The server is the only caller of the hub: it sends no `Origin`,
// which the hub accepts without any CORS setup, and clients read one shared state over the
// existing channel. The hub owns ports, sign-in and what runs; this only lists, starts and stops.
// With a hub command set, the server also runs the hub itself whenever nothing answers at its URL.
import * as NodeOS from "node:os";

import {
  DEFAULT_SERVER_HUB_URL,
  normalizeServerHubUrl,
  SERVER_HUB_API_VERSION,
  SERVER_HUB_IN_PROGRESS_STATUSES,
  ServerHubDefinitions,
  ServerHubError,
  ServerHubLogs,
  ServerHubServer,
  ServerHubState as ServerHubStateSchema,
  ServerHubStatus,
  type ServerHubDefinition,
  type ServerHubDefinitionsInput,
  type ServerHubLogsInput,
  type ServerHubServerInput,
  type ServerHubStartInput,
  type ServerHubState,
} from "@t3tools/contracts/serverHub";
import * as Context from "effect/Context";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

import * as ServerSettings from "../serverSettings.ts";
import { parseSseLines } from "./sse.ts";

const PROBE_TIMEOUT = "3 seconds";
const CALL_TIMEOUT = "15 seconds";
// The hub waits up to two minutes for a server to accept connections.
const START_TIMEOUT = "130 seconds";
// Preparing a worktree copies env files and clones node_modules.
const PREPARE_TIMEOUT = "5 minutes";
const POLL_BUSY = "2 seconds";
const POLL_IDLE = "10 seconds";
const RETRY_DELAY = "5 seconds";
const OFF_DELAY = "30 seconds";
// How often a hub someone else runs is checked for, so the command can take over when it stops.
const SUPERVISE_INTERVAL = "15 seconds";
const RESTART_DELAY = "10 seconds";
const OUTPUT_TAIL_LENGTH = 2000;

const Info = Schema.Struct({
  api: Schema.Number,
  features: Schema.optionalKey(Schema.Array(Schema.String)),
});

interface Config {
  readonly enabled: boolean;
  readonly url: string;
  readonly command: string;
}

const toConfig = (settings: {
  readonly serverHubEnabled: boolean;
  readonly serverHubUrl: string;
  readonly serverHubCommand: string;
}): Config => ({
  enabled: settings.serverHubEnabled,
  url: normalizeServerHubUrl(settings.serverHubUrl),
  command: settings.serverHubCommand.trim(),
});

const offState = (url: string): ServerHubState => ({
  enabled: false,
  url,
  reachable: false,
  error: null,
  features: [],
  status: null,
});

const downState = (url: string, error: string): ServerHubState => ({
  ...offState(url),
  enabled: true,
  error,
});

const isHubError = Schema.is(ServerHubError);
const serializeState = Schema.encodeSync(Schema.fromJsonString(ServerHubStateSchema));
const decodeStatusEvent = Schema.decodeUnknownEffect(Schema.fromJsonString(ServerHubStatus));

const describe = (cause: unknown): string =>
  isHubError(cause)
    ? cause.detail
    : cause instanceof Error && cause.message
      ? cause.message
      : String(cause);

const answered = (operation: string, status: number) =>
  new ServerHubError({ operation, detail: `the hub answered ${status}` });

const failure = (operation: string, cause: unknown) =>
  isHubError(cause) ? cause : new ServerHubError({ operation, detail: describe(cause) });

const errorText = (body: unknown): string | undefined =>
  typeof body === "object" &&
  body !== null &&
  "error" in body &&
  typeof body.error === "string" &&
  body.error !== ""
    ? body.error
    : undefined;

export class ServerHub extends Context.Service<
  ServerHub,
  {
    /** Every subscriber shares one watcher, which runs only while someone is subscribed. */
    readonly states: Stream.Stream<ServerHubState>;
    /** Probes the hub again now, instead of waiting out its retry delay. */
    readonly refresh: Effect.Effect<void>;
    readonly definitions: (
      input: ServerHubDefinitionsInput,
    ) => Effect.Effect<ReadonlyArray<ServerHubDefinition>, ServerHubError>;
    readonly start: (input: ServerHubStartInput) => Effect.Effect<ServerHubServer, ServerHubError>;
    readonly stop: (input: ServerHubServerInput) => Effect.Effect<ServerHubServer, ServerHubError>;
    readonly logs: (input: ServerHubLogsInput) => Effect.Effect<ServerHubLogs, ServerHubError>;
    /** Readies a new worktree for the hub's dev servers, when the hub offers it. Never fails. */
    readonly prepareWorktree: (worktree: string) => Effect.Effect<void>;
  }
>()("t3/serverHub/ServerHub") {}

const make = Effect.gen(function* () {
  const http = yield* HttpClient.HttpClient;
  const settings = yield* ServerSettings.ServerSettingsService;
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const kick = yield* Queue.sliding<void>(1);
  // Mutations in flight. Starting a server blocks for up to two minutes while the hub lists it
  // as installing, so the watcher polls quickly meanwhile.
  let mutating = 0;
  // What the hub command is doing, so an unreachable hub can say why.
  let command:
    | { readonly running: true }
    | { readonly running: false; readonly failure: string }
    | null = null;

  const config = settings.getSettings.pipe(
    Effect.map(toConfig),
    Effect.orElseSucceed((): Config => ({
      enabled: false,
      url: DEFAULT_SERVER_HUB_URL,
      command: "",
    })),
  );

  const execute = (request: HttpClientRequest.HttpClientRequest, timeout: Duration.Input) =>
    http
      .execute(request)
      .pipe(
        Effect.provideService(HttpClient.TracerPropagationEnabled, false),
        Effect.timeout(timeout),
      );

  const call = Effect.fn("ServerHub.call")(function* <A, I>(
    operation: string,
    path: string,
    schema: Schema.Codec<A, I>,
    options?: {
      readonly body?: unknown;
      readonly timeout?: Duration.Input;
    },
  ) {
    const cfg = yield* config;
    if (!cfg.enabled) {
      return yield* new ServerHubError({ operation, detail: "the Server hub is off." });
    }
    const url = `${cfg.url}${path}`;
    const request =
      options?.body === undefined
        ? HttpClientRequest.get(url)
        : HttpClientRequest.post(url).pipe(HttpClientRequest.bodyJsonUnsafe(options.body));
    const response = yield* execute(request, options?.timeout ?? CALL_TIMEOUT);
    if (response.status < 200 || response.status >= 300) {
      const body = yield* response.json.pipe(Effect.orElseSucceed((): unknown => undefined));
      return yield* new ServerHubError({
        operation,
        detail: errorText(body) ?? `the hub answered ${response.status}.`,
      });
    }
    return yield* HttpClientResponse.schemaBodyJson(schema)(response);
  });

  const guard = <A, E, R>(operation: string, effect: Effect.Effect<A, E, R>) =>
    effect.pipe(Effect.mapError((cause) => failure(operation, cause)));

  const mutate = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    Effect.acquireUseRelease(
      Effect.sync(() => {
        mutating += 1;
        Queue.offerUnsafe(kick, undefined);
      }),
      () => effect,
      () =>
        Effect.sync(() => {
          mutating -= 1;
          Queue.offerUnsafe(kick, undefined);
        }),
    );

  /** Waits out the delay, or until something asks to look again. */
  const pause = (duration: Duration.Input) =>
    Queue.take(kick).pipe(Effect.timeoutOrElse({ duration, orElse: () => Effect.void }));

  /** Ends when the settings name another hub, or turn the feature off or on. */
  const configChanged = (current: Config) =>
    settings.streamChanges.pipe(
      Stream.map(toConfig),
      Stream.filter(
        (next) =>
          next.enabled !== current.enabled ||
          next.url !== current.url ||
          next.command !== current.command,
      ),
      Stream.runHead,
      // A stream that ends without a change means none will come, so wait for the watcher's own end.
      Effect.flatMap(Option.match({ onNone: () => Effect.never, onSome: () => Effect.void })),
    );

  type Publish = (state: ServerHubState) => Effect.Effect<void>;

  const probe = Effect.fn("ServerHub.probe")(function* (cfg: Config) {
    const response = yield* execute(HttpClientRequest.get(`${cfg.url}/api/info`), PROBE_TIMEOUT);
    // A hub without `/api/info` is on v1 with none of the later features.
    if (response.status === 404) return [];
    if (response.status !== 200) return yield* answered("probe", response.status);
    const info = yield* HttpClientResponse.schemaBodyJson(Info)(response);
    if (info.api !== SERVER_HUB_API_VERSION) {
      return yield* new ServerHubError({
        operation: "probe",
        detail: `the hub speaks API v${info.api}, not v${SERVER_HUB_API_VERSION}`,
      });
    }
    return info.features ?? [];
  });

  const readStatus = Effect.fn("ServerHub.readStatus")(function* (cfg: Config) {
    const response = yield* execute(HttpClientRequest.get(`${cfg.url}/api/status`), PROBE_TIMEOUT);
    if (response.status !== 200) return yield* answered("status", response.status);
    return yield* HttpClientResponse.schemaBodyJson(ServerHubStatus)(response);
  });

  const watchEvents = (cfg: Config, features: ReadonlyArray<string>, publish: Publish) =>
    Effect.scoped(
      Effect.gen(function* () {
        const response = yield* execute(
          HttpClientRequest.get(`${cfg.url}/api/events`).pipe(
            HttpClientRequest.setHeader("accept", "text/event-stream"),
          ),
          PROBE_TIMEOUT,
        );
        if (response.status !== 200) {
          return yield* answered("events", response.status);
        }
        yield* parseSseLines(response.stream.pipe(Stream.decodeText(), Stream.splitLines)).pipe(
          Stream.filter((event) => event.event === "status"),
          Stream.runForEach((event) =>
            decodeStatusEvent(event.data).pipe(
              Effect.flatMap((status) =>
                publish({
                  enabled: true,
                  url: cfg.url,
                  reachable: true,
                  error: null,
                  features,
                  status,
                }),
              ),
              // One malformed event is not worth dropping the connection; the next replaces it.
              Effect.ignore,
            ),
          ),
        );
        return yield* new ServerHubError({
          operation: "events",
          detail: "the hub closed the event stream",
        });
      }),
    );

  const watchPolling = Effect.fn("ServerHub.watchPolling")(function* (
    cfg: Config,
    features: ReadonlyArray<string>,
    publish: Publish,
  ) {
    while (true) {
      const status = yield* readStatus(cfg);
      yield* publish({
        enabled: true,
        url: cfg.url,
        reachable: true,
        error: null,
        features,
        status,
      });
      const settling =
        mutating > 0 ||
        status.running.some((server) => SERVER_HUB_IN_PROGRESS_STATUSES.has(server.status));
      yield* pause(settling ? POLL_BUSY : POLL_IDLE);
    }
  });

  /** One connection to the hub, until it fails or the settings change. */
  const session = Effect.fn("ServerHub.session")(function* (cfg: Config, publish: Publish) {
    yield* Effect.gen(function* () {
      const features = yield* probe(cfg);
      return yield* features.includes("events")
        ? watchEvents(cfg, features, publish)
        : watchPolling(cfg, features, publish);
    }).pipe(
      Effect.raceFirst(configChanged(cfg)),
      Effect.catch((cause) =>
        publish(
          downState(
            cfg.url,
            command === null
              ? describe(cause)
              : command.running
                ? "waiting for the hub command to start the hub"
                : command.failure,
          ),
        ),
      ),
    );
  });

  const watch = Effect.fn("ServerHub.watch")(function* (publish: Publish) {
    while (true) {
      const cfg = yield* config;
      if (!cfg.enabled) {
        yield* publish(offState(cfg.url));
        yield* Effect.raceFirst(pause(OFF_DELAY), configChanged(cfg));
        continue;
      }
      yield* session(cfg, publish);
      yield* pause(RETRY_DELAY);
    }
  });

  /** Runs the hub command until it exits; closing the scope stops its whole process group. */
  const runCommand = Effect.fn("ServerHub.runCommand")(function* (line: string) {
    const child = yield* spawner.spawn(
      ChildProcess.make(line, [], {
        cwd: NodeOS.homedir(),
        shell: true,
        stdin: "ignore",
        stdout: "pipe",
        stderr: "pipe",
      }),
    );
    let output = "";
    yield* child.all.pipe(
      Stream.decodeText(),
      Stream.runForEach((text) =>
        Effect.sync(() => {
          output = (output + text).slice(-OUTPUT_TAIL_LENGTH);
        }),
      ),
      Effect.ignore,
      Effect.forkScoped,
    );
    command = { running: true };
    Queue.offerUnsafe(kick, undefined);
    const code = yield* child.exitCode;
    const lastLine = output.trim().split("\n").at(-1);
    return `the hub command exited with code ${code}${lastLine ? `: ${lastLine}` : ""}`;
  });

  /** Keeps the hub command running while the feature is on and no other hub answers. */
  const supervise = Effect.fn("ServerHub.supervise")(function* () {
    while (true) {
      const cfg = yield* config;
      if (!cfg.enabled || cfg.command === "") {
        command = null;
        yield* configChanged(cfg);
        continue;
      }
      const answering = yield* probe(cfg).pipe(
        Effect.as(true),
        Effect.orElseSucceed(() => false),
      );
      if (answering) {
        command = null;
        yield* configChanged(cfg).pipe(
          Effect.timeoutOrElse({ duration: SUPERVISE_INTERVAL, orElse: () => Effect.void }),
        );
        continue;
      }
      const exited = yield* Effect.scoped(runCommand(cfg.command)).pipe(
        Effect.catch((cause) => Effect.succeed(`the hub command failed: ${describe(cause)}`)),
        Effect.asSome,
        Effect.raceFirst(configChanged(cfg).pipe(Effect.as(Option.none<string>()))),
      );
      if (Option.isNone(exited)) continue;
      command = { running: false, failure: exited.value };
      yield* Effect.logWarning("Server hub command exited", { detail: exited.value });
      Queue.offerUnsafe(kick, undefined);
      yield* configChanged(cfg).pipe(
        Effect.timeoutOrElse({ duration: RESTART_DELAY, orElse: () => Effect.void }),
      );
    }
  });

  yield* Effect.forkScoped(supervise());

  const states = Stream.callback<ServerHubState>(
    Effect.fnUntraced(function* (mailbox) {
      let last: string | undefined;
      yield* Effect.forkScoped(
        watch((state) =>
          Effect.sync(() => {
            const serialized = serializeState(state);
            if (serialized === last) return;
            last = serialized;
            Queue.offerUnsafe(mailbox, state);
          }),
        ),
      );
    }),
    { bufferSize: 1, strategy: "sliding" },
  ).pipe(Stream.share({ capacity: 1, strategy: "sliding", replay: 1 }));

  const states$ = yield* states;

  return ServerHub.of({
    states: states$,
    refresh: Queue.offer(kick, undefined).pipe(Effect.asVoid),
    definitions: Effect.fn("ServerHub.definitions")(function* (input: ServerHubDefinitionsInput) {
      return yield* guard(
        "definitions",
        call(
          "definitions",
          `/api/definitions?worktree=${encodeURIComponent(input.worktree)}`,
          ServerHubDefinitions,
        ),
      );
    }),
    start: Effect.fn("ServerHub.start")(function* (input: ServerHubStartInput) {
      return yield* guard(
        "start",
        mutate(
          call("start", "/api/servers", ServerHubServer, { body: input, timeout: START_TIMEOUT }),
        ),
      );
    }),
    stop: Effect.fn("ServerHub.stop")(function* (input: ServerHubServerInput) {
      return yield* guard(
        "stop",
        mutate(
          call("stop", `/api/servers/${encodeURIComponent(input.id)}/stop`, ServerHubServer, {
            body: {},
          }),
        ),
      );
    }),
    prepareWorktree: Effect.fn("ServerHub.prepareWorktree")(
      function* (worktree: string) {
        const cfg = yield* config;
        if (!cfg.enabled) return;
        const features = yield* probe(cfg);
        if (!features.includes("prepareWorktree")) return;
        const response = yield* execute(
          HttpClientRequest.post(`${cfg.url}/api/worktrees/prepare`).pipe(
            HttpClientRequest.bodyJsonUnsafe({ worktree }),
          ),
          PREPARE_TIMEOUT,
        );
        yield* Effect.logDebug("Server hub prepared a worktree", {
          worktree,
          status: response.status,
        });
      },
      (effect, worktree) =>
        Effect.catch(effect, (cause) =>
          Effect.logDebug("Server hub could not prepare a worktree", { worktree, cause }),
        ),
    ),
    logs: Effect.fn("ServerHub.logs")(function* (input: ServerHubLogsInput) {
      return yield* guard(
        "logs",
        call(
          "logs",
          `/api/servers/${encodeURIComponent(input.id)}/logs${input.lines === undefined ? "" : `?lines=${input.lines}`}`,
          ServerHubLogs,
        ),
      );
    }),
  });
});

export const layer: Layer.Layer<
  ServerHub,
  never,
  | HttpClient.HttpClient
  | ServerSettings.ServerSettingsService
  | ChildProcessSpawner.ChildProcessSpawner
> = Layer.effect(ServerHub, make);
