// Fork: Nexus code navigation. One running language server and the little of LSP's client side
// that go-to-definition and find-references need.
import {
  type LanguageServerConfig,
  LanguageServerRequestError,
  LanguageServerStartError,
} from "@t3tools/contracts/languageServer";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Queue from "effect/Queue";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";

import { encodeLanguageServerMessage, LanguageServerMessageDecoder } from "./framing.ts";

// Long enough for a first definition while the server loads a large project.
const REQUEST_TIMEOUT = "20 seconds";
const SHUTDOWN_TIMEOUT = "1 second";
// Enough of stderr to explain a server that exits at startup.
const STDERR_TAIL_LENGTH = 4_000;

export interface LanguageServerSession {
  readonly request: (
    method: string,
    params: unknown,
  ) => Effect.Effect<unknown, LanguageServerRequestError>;
  readonly notify: (method: string, params: unknown) => Effect.Effect<void>;
  /**
   * True until the server first publishes diagnostics. tsserver, for one, publishes them once it
   * has loaded the project; before then a definition in another file resolves to its import.
   */
  readonly isLoading: () => boolean;
  /** Completes when the server first publishes diagnostics. */
  readonly loaded: Effect.Effect<void>;
  /** True once the server's output ends, as when it exits. */
  readonly isClosed: () => boolean;
  /** Completes when the server's output ends. */
  readonly exited: Effect.Effect<void>;
}

interface JsonRpcMessage {
  readonly id?: number | string | null;
  readonly method?: string;
  readonly params?: unknown;
  readonly result?: unknown;
  readonly error?: unknown;
}

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown));

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** What this client answers to a request the server makes of it. */
function answerServerRequest(
  method: string,
  params: unknown,
  workspaceFolders: ReadonlyArray<{ uri: string; name: string }>,
): { result: unknown } | { error: { code: number; message: string } } {
  switch (method) {
    case "workspace/configuration": {
      const items = isRecord(params) && Array.isArray(params.items) ? params.items : [];
      return { result: items.map(() => null) };
    }
    case "workspace/workspaceFolders":
      return { result: workspaceFolders };
    case "client/registerCapability":
    case "client/unregisterCapability":
    case "window/workDoneProgress/create":
    case "window/showMessageRequest":
      return { result: null };
    default:
      return { error: { code: -32601, message: `Unhandled method ${method}` } };
  }
}

/** Starts a language server in `cwd` and initializes it; closing the scope stops it. */
export const startLanguageServerSession = Effect.fn("LanguageServerSession.start")(
  function* (input: {
    readonly config: LanguageServerConfig;
    readonly command: string;
    readonly cwd: string;
    /** Added to the server's own environment. */
    readonly env?: Readonly<Record<string, string>>;
    readonly rootUri: string;
    readonly initializationOptions: Record<string, unknown> | undefined;
  }) {
    const serverId = input.config.id;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const child = yield* spawner
      .spawn(
        ChildProcess.make(input.command, [...input.config.args], {
          cwd: input.cwd,
          ...(input.env === undefined ? {} : { env: input.env, extendEnv: true }),
          detached: false,
          shell: false,
          stdin: "pipe",
          stdout: "pipe",
          stderr: "pipe",
        }),
      )
      .pipe(Effect.mapError((cause) => new LanguageServerStartError({ serverId, cause })));

    const stdin = yield* Queue.unbounded<Uint8Array>();
    yield* Stream.fromQueue(stdin).pipe(
      Stream.run(child.stdin),
      Effect.catchCause((cause) => Effect.logWarning("language server stdin closed", { cause })),
      Effect.forkScoped,
    );
    const write = (message: JsonRpcMessage & { readonly jsonrpc: "2.0" }) =>
      Queue.offer(stdin, encodeLanguageServerMessage(JSON.stringify(message))).pipe(Effect.asVoid);

    let stderrTail = "";
    yield* child.stderr.pipe(
      Stream.decodeText(),
      Stream.runForEach((text) =>
        Effect.sync(() => {
          stderrTail = (stderrTail + text).slice(-STDERR_TAIL_LENGTH);
        }),
      ),
      Effect.ignore,
      Effect.forkScoped,
    );

    const workspaceFolders = [
      { uri: input.rootUri, name: input.cwd.split(/[\\/]/).findLast(Boolean) ?? input.cwd },
    ];
    const pending = new Map<
      number,
      {
        readonly method: string;
        readonly deferred: Deferred.Deferred<unknown, LanguageServerRequestError>;
      }
    >();
    let nextId = 1;
    let loading = true;
    let closed = false;
    const exited = yield* Deferred.make<void>();
    const loaded = yield* Deferred.make<void>();

    // Per message, under the session's span.
    const handle = Effect.fnUntraced(function* (raw: string) {
      const decoded = decodeJson(raw);
      if (Option.isNone(decoded) || !isRecord(decoded.value)) return;
      const message: JsonRpcMessage = decoded.value;
      if (message.method === undefined) {
        if (typeof message.id !== "number") return;
        const waiting = pending.get(message.id);
        if (!waiting) return;
        pending.delete(message.id);
        yield* message.error === undefined
          ? Deferred.succeed(waiting.deferred, message.result ?? null)
          : Deferred.fail(
              waiting.deferred,
              new LanguageServerRequestError({
                serverId,
                method: waiting.method,
                cause: message.error,
              }),
            );
        return;
      }
      if (message.id !== undefined && message.id !== null) {
        yield* write({
          jsonrpc: "2.0",
          id: message.id,
          ...answerServerRequest(message.method, message.params, workspaceFolders),
        });
        return;
      }
      if (message.method === "textDocument/publishDiagnostics" && loading) {
        loading = false;
        yield* Deferred.succeed(loaded, undefined);
      }
    });

    const decoder = new LanguageServerMessageDecoder();
    yield* child.stdout.pipe(
      Stream.map((chunk) => decoder.push(chunk)),
      Stream.flattenIterable,
      Stream.runForEach(handle),
      Effect.ignore,
      Effect.ensuring(
        Effect.gen(function* () {
          closed = true;
          const cause = new Error(stderrTail.trim() || "The language server exited.");
          for (const { method, deferred } of pending.values()) {
            yield* Deferred.fail(
              deferred,
              new LanguageServerRequestError({ serverId, method, cause }),
            );
          }
          pending.clear();
          yield* Deferred.succeed(exited, undefined);
        }),
      ),
      Effect.forkScoped,
    );

    const request = Effect.fn("LanguageServerSession.request")(function* (
      method: string,
      params: unknown,
    ) {
      yield* Effect.annotateCurrentSpan({ serverId, method });
      if (closed) {
        return yield* new LanguageServerRequestError({
          serverId,
          method,
          cause: new Error(stderrTail.trim() || "The language server exited."),
        });
      }
      const id = nextId++;
      const deferred = yield* Deferred.make<unknown, LanguageServerRequestError>();
      pending.set(id, { method, deferred });
      yield* write({ jsonrpc: "2.0", id, method, params });
      return yield* Deferred.await(deferred).pipe(
        Effect.timeoutOrElse({
          duration: REQUEST_TIMEOUT,
          orElse: () =>
            write({ jsonrpc: "2.0", method: "$/cancelRequest", params: { id } }).pipe(
              Effect.andThen(
                Effect.fail(
                  new LanguageServerRequestError({
                    serverId,
                    method,
                    cause: new Error(`No answer within ${REQUEST_TIMEOUT}.`),
                  }),
                ),
              ),
            ),
        }),
        Effect.ensuring(Effect.sync(() => pending.delete(id))),
      );
    });

    const notify = (method: string, params: unknown) => write({ jsonrpc: "2.0", method, params });

    // Runs before the spawner's kill, so a server that honours `shutdown` exits on its own.
    yield* Effect.addFinalizer(() =>
      closed
        ? Effect.void
        : request("shutdown", null).pipe(
            Effect.andThen(notify("exit", null)),
            Effect.timeoutOrElse({ duration: SHUTDOWN_TIMEOUT, orElse: () => Effect.void }),
            Effect.ignore,
          ),
    );

    yield* request("initialize", {
      processId: null,
      rootUri: input.rootUri,
      rootPath: input.cwd,
      workspaceFolders,
      capabilities: {
        general: { positionEncodings: ["utf-16"] },
        textDocument: {
          synchronization: { dynamicRegistration: false },
          definition: { linkSupport: true },
          references: {},
          publishDiagnostics: {},
        },
        window: { workDoneProgress: true },
        workspace: { configuration: true, workspaceFolders: true },
      },
      ...(input.initializationOptions
        ? { initializationOptions: input.initializationOptions }
        : {}),
    }).pipe(Effect.mapError((cause) => new LanguageServerStartError({ serverId, cause })));
    yield* notify("initialized", {});

    return {
      request,
      notify,
      isLoading: () => loading,
      loaded: Deferred.await(loaded),
      isClosed: () => closed,
      exited: Deferred.await(exited),
    } satisfies LanguageServerSession;
  },
);
