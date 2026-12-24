// Fork: Nexus code navigation. Runs the language servers the user configures, one per server and
// workspace, and answers go-to-definition and find-references with locations.
import * as NodeURL from "node:url";

import {
  type LanguageServerConfig,
  LanguageServerFileReadError,
  type LanguageServerLocation,
  type LanguageServerLocations,
  languageServerForPath,
  languageServerLanguageId,
  LanguageServerNotConfiguredError,
  LanguageServerNotFoundError,
  type LanguageServerQueryInput,
  type LanguageServerError,
  type LanguageServerStartError,
} from "@t3tools/contracts/languageServer";
import { resolveCommandPath, resolveCommandPaths } from "@t3tools/shared/shell";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schedule from "effect/Schedule";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as HostProcess from "@t3tools/shared/HostProcess";
import * as Option from "effect/Option";

import * as FolderEnvironment from "../folderEnvironment/FolderEnvironment.ts";
import * as ServerSettings from "../serverSettings.ts";
import { type LanguageServerSession, startLanguageServerSession } from "./LanguageServerSession.ts";

// Long, since a server reloads the whole project after it stops.
const IDLE_STOP_AFTER_MS = 5 * 60_000;
// Long enough for tsserver to load a large project; a server that never publishes diagnostics
// costs this once.
const FIRST_LOAD_WAIT = "8 seconds";
const MAX_LOCATIONS = 500;
const PREVIEW_LENGTH = 240;

export class LanguageServerManager extends Context.Service<
  LanguageServerManager,
  {
    readonly definition: (
      input: LanguageServerQueryInput,
    ) => Effect.Effect<LanguageServerLocations, LanguageServerError>;
    readonly references: (
      input: LanguageServerQueryInput,
    ) => Effect.Effect<LanguageServerLocations, LanguageServerError>;
  }
>()("t3/languageServer/LanguageServerManager") {}

interface PoolEntry {
  /** The settings it started with; a change starts a new server. */
  readonly fingerprint: string;
  readonly scope: Scope.Closeable;
  readonly session: Deferred.Deferred<
    LanguageServerSession,
    LanguageServerNotFoundError | LanguageServerStartError
  >;
  /** One query at a time, since each opens and closes its file. */
  readonly lock: Semaphore.Semaphore;
  lastUsedAt: number;
  /** A new server's first query waits for it to load the project, once. */
  waitedForLoad: boolean;
}

type FoundLocation = Pick<LanguageServerLocation, "path" | "range">;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isRange = (value: unknown): value is FoundLocation["range"] =>
  isRecord(value) && isRecord(value.start) && isRecord(value.end);

/** A definition or references result: a Location, an array of them, or LocationLinks. */
function parseLocations(result: unknown): FoundLocation[] {
  const items = Array.isArray(result) ? result : result == null ? [] : [result];
  // tsserver can name a declaration twice, as both a reference and its definition.
  const seen = new Set<string>();
  return items.flatMap((item): FoundLocation[] => {
    if (!isRecord(item)) return [];
    const uri = typeof item.targetUri === "string" ? item.targetUri : item.uri;
    const range = item.targetSelectionRange ?? item.targetRange ?? item.range;
    if (typeof uri !== "string" || !uri.startsWith("file:") || !isRange(range)) return [];
    const key = `${uri}:${range.start.line}:${range.start.character}`;
    if (seen.has(key)) return [];
    seen.add(key);
    return [{ path: NodeURL.fileURLToPath(uri), range }];
  });
}

const configFingerprint = (config: LanguageServerConfig) =>
  JSON.stringify([config.command, config.args, config.initializationOptions ?? null]);

const make = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const hostEnvironment = yield* HostProcess.Environment;
  // Optional, so runtimes and tests without it run servers with the server's own environment.
  const folderEnvironment = yield* Effect.serviceOption(FolderEnvironment.FolderEnvironment);
  const layerScope = yield* Effect.scope;
  const pool = new Map<string, PoolEntry>();

  const exists = (file: string) => fileSystem.exists(file).pipe(Effect.orElseSucceed(() => false));
  const findOnPath = (command: string, env: NodeJS.ProcessEnv) =>
    resolveCommandPath(command, { env }).pipe(
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, path),
    );

  // Node resolves packages from the nearest node_modules up the tree, which in a monorepo is
  // often the repository root rather than the package the thread works in.
  const findUp = Effect.fn("LanguageServerManager.findUp")(function* (
    cwd: string,
    relative: string,
  ) {
    for (let dir = cwd; ; dir = path.dirname(dir)) {
      const candidate = path.join(dir, "node_modules", relative);
      if (yield* exists(candidate)) return candidate;
      if (path.dirname(dir) === dir) return undefined;
    }
  });

  const closeEntry = (key: string, entry: PoolEntry) =>
    Effect.suspend(() => {
      if (pool.get(key) === entry) pool.delete(key);
      return Scope.close(entry.scope, Exit.void);
    });

  const resolveCommand = Effect.fn("LanguageServerManager.resolveCommand")(function* (
    config: LanguageServerConfig,
    cwd: string,
    env: NodeJS.ProcessEnv,
  ) {
    if (/[\\/]/.test(config.command)) return path.resolve(cwd, config.command);
    const local = yield* findUp(cwd, path.join(".bin", config.command));
    if (local) return local;
    const onPath = yield* findOnPath(config.command, env);
    if (onPath) return onPath;
    return yield* new LanguageServerNotFoundError({
      serverId: config.id,
      command: config.command,
    });
  });

  // typescript-language-server needs a TypeScript install; a workspace with none of its own or
  // above it, such as one that compiles with the native preview, borrows the one on PATH.
  const typescriptFallback = Effect.fn("LanguageServerManager.typescriptFallback")(function* (
    command: string,
    cwd: string,
    env: NodeJS.ProcessEnv,
  ) {
    if (path.basename(command) !== "typescript-language-server") return undefined;
    const installed = yield* findUp(cwd, path.join("typescript", "lib", "tsserver.js"));
    // The server finds the workspace's own copy, but not one hoisted above it.
    if (installed) {
      return installed === path.join(cwd, "node_modules", "typescript", "lib", "tsserver.js")
        ? undefined
        : { tsserver: { path: installed } };
    }
    // Version manager shims, such as mise's, come first on PATH but are not the install itself.
    const candidates = yield* resolveCommandPaths("tsserver", { env, until: () => false }).pipe(
      Effect.provideService(FileSystem.FileSystem, fileSystem),
      Effect.provideService(Path.Path, path),
    );
    for (const tsserver of candidates) {
      const binary = yield* fileSystem
        .realPath(tsserver)
        .pipe(Effect.orElseSucceed(() => tsserver));
      const lib = path.join(path.dirname(binary), "..", "lib", "tsserver.js");
      if (yield* exists(lib)) return { tsserver: { path: lib } };
    }
    return undefined;
  });

  const startEntry = Effect.fn("LanguageServerManager.startEntry")(function* (
    key: string,
    fingerprint: string,
    config: LanguageServerConfig,
    cwd: string,
  ) {
    const entry: PoolEntry = {
      fingerprint,
      scope: yield* Scope.make(),
      session: yield* Deferred.make<
        LanguageServerSession,
        LanguageServerNotFoundError | LanguageServerStartError
      >(),
      lock: yield* Semaphore.make(1),
      lastUsedAt: yield* Clock.currentTimeMillis,
      waitedForLoad: false,
    };
    pool.set(key, entry);
    yield* Effect.gen(function* () {
      // Fork: Nexus folder environments. The folder's own tool versions, such as its Node.
      const folderVariables = Option.isSome(folderEnvironment)
        ? yield* folderEnvironment.value.forProcess(cwd)
        : {};
      const env = { ...hostEnvironment, ...folderVariables };
      const command = yield* resolveCommand(config, cwd, env);
      const fallback = yield* typescriptFallback(command, cwd, env);
      const initializationOptions =
        fallback || config.initializationOptions
          ? { ...fallback, ...config.initializationOptions }
          : undefined;
      return yield* startLanguageServerSession({
        config,
        command,
        cwd,
        env: folderVariables,
        rootUri: NodeURL.pathToFileURL(cwd).href,
        initializationOptions,
      }).pipe(Scope.provide(entry.scope));
    }).pipe(
      Effect.provideService(ChildProcessSpawner.ChildProcessSpawner, spawner),
      Effect.exit,
      Effect.flatMap((exit) =>
        Deferred.done(entry.session, exit).pipe(
          Effect.andThen(
            // A failed start is forgotten, so the next query tries again; so is a server that exits.
            Exit.isSuccess(exit) ? exit.value.exited : Effect.void,
          ),
          Effect.andThen(closeEntry(key, entry)),
        ),
      ),
      Effect.forkIn(layerScope),
    );
    return entry;
  });

  const acquire = Effect.fn("LanguageServerManager.acquire")(function* (
    config: LanguageServerConfig,
    cwd: string,
  ) {
    const key = `${config.id}\u0000${cwd}`;
    const fingerprint = configFingerprint(config);
    let entry = pool.get(key);
    if (entry && entry.fingerprint !== fingerprint) {
      yield* closeEntry(key, entry);
      entry = undefined;
    }
    entry ??= yield* startEntry(key, fingerprint, config, cwd);
    let session = yield* Deferred.await(entry.session);
    // A server that just exited is still pooled until its watcher runs; start a new one now.
    if (session.isClosed()) {
      yield* closeEntry(key, entry);
      entry = yield* startEntry(key, fingerprint, config, cwd);
      session = yield* Deferred.await(entry.session);
    }
    entry.lastUsedAt = yield* Clock.currentTimeMillis;
    return { entry, session };
  });

  const withPreviews = Effect.fn("LanguageServerManager.withPreviews")(function* (
    found: ReadonlyArray<FoundLocation>,
    cwd: string,
    shown: { readonly path: string; readonly text: string },
  ) {
    const lines = new Map<string, ReadonlyArray<string>>([[shown.path, shown.text.split("\n")]]);
    for (const location of found) {
      if (lines.has(location.path)) continue;
      const text = yield* fileSystem
        .readFileString(location.path)
        .pipe(Effect.orElseSucceed(() => ""));
      lines.set(location.path, text.split("\n"));
    }
    return found.map((location): LanguageServerLocation => {
      const relativePath = path.relative(cwd, location.path);
      const inside =
        relativePath !== "" && !relativePath.startsWith("..") && !path.isAbsolute(relativePath);
      return {
        path: location.path,
        ...(inside ? { relativePath } : {}),
        range: location.range,
        preview: (lines.get(location.path)?.[location.range.start.line] ?? "")
          .trim()
          .slice(0, PREVIEW_LENGTH),
      };
    });
  });

  // The traced operations below cover this helper's work.
  const query = Effect.fnUntraced(function* (
    method: "textDocument/definition" | "textDocument/references",
    input: LanguageServerQueryInput,
  ) {
    const cwd = path.resolve(input.cwd);
    const absolutePath = path.resolve(cwd, input.path);
    const configs = yield* serverSettings.getSettings.pipe(
      Effect.map((settings) => (settings.codeNavigationEnabled ? settings.languageServers : [])),
      Effect.orElseSucceed(() => []),
    );
    const config = languageServerForPath(configs, absolutePath);
    if (!config) return yield* new LanguageServerNotConfiguredError({ path: input.path });
    const { entry, session } = yield* acquire(config, cwd);
    const text =
      input.content ??
      (yield* fileSystem
        .readFileString(absolutePath)
        .pipe(
          Effect.mapError((cause) => new LanguageServerFileReadError({ path: input.path, cause })),
        ));
    const uri = NodeURL.pathToFileURL(absolutePath).href;
    // Opened for this query only, so shown text never outlives it and the server reads the
    // file from disk again afterwards.
    const result = yield* session
      .notify("textDocument/didOpen", {
        textDocument: {
          uri,
          languageId: languageServerLanguageId(config, absolutePath),
          version: 1,
          text,
        },
      })
      .pipe(
        Effect.andThen(
          Effect.suspend(() => {
            if (entry.waitedForLoad || !session.isLoading()) return Effect.void;
            entry.waitedForLoad = true;
            return session.loaded.pipe(
              Effect.timeoutOrElse({ duration: FIRST_LOAD_WAIT, orElse: () => Effect.void }),
            );
          }),
        ),
        Effect.andThen(
          session.request(method, {
            textDocument: { uri },
            position: input.position,
            ...(method === "textDocument/references"
              ? { context: { includeDeclaration: true } }
              : {}),
          }),
        ),
        Effect.ensuring(session.notify("textDocument/didClose", { textDocument: { uri } })),
        entry.lock.withPermits(1),
      );
    const found = parseLocations(result);
    return {
      locations: yield* withPreviews(found.slice(0, MAX_LOCATIONS), cwd, {
        path: absolutePath,
        text,
      }),
      truncated: found.length > MAX_LOCATIONS,
      loading: session.isLoading(),
    } satisfies LanguageServerLocations;
  });

  const definition = Effect.fn("LanguageServerManager.definition")(function* (
    input: LanguageServerQueryInput,
  ) {
    return yield* query("textDocument/definition", input);
  });

  const references = Effect.fn("LanguageServerManager.references")(function* (
    input: LanguageServerQueryInput,
  ) {
    return yield* query("textDocument/references", input);
  });

  yield* Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    for (const [key, entry] of pool) {
      if (now - entry.lastUsedAt > IDLE_STOP_AFTER_MS) yield* closeEntry(key, entry);
    }
  }).pipe(Effect.repeat(Schedule.spaced("1 minute")), Effect.forkIn(layerScope));

  yield* Effect.addFinalizer(() =>
    Effect.forEach([...pool], ([key, entry]) => closeEntry(key, entry), { discard: true }),
  );

  return LanguageServerManager.of({ definition, references });
});

export const layer = Layer.effect(LanguageServerManager, make);
