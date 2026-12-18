// Fork: Nexus code navigation. Language servers the user configures answer go-to-definition and
// find-references for files shown in the Diff, pull request and file tabs.
import * as Rpc from "effect/rpc/Rpc";
import * as Schema from "effect/Schema";
import { NonNegativeInt, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { AuthTerminalOperateScope, EnvironmentAuthorizationError } from "./auth.ts";
import type { NexusRpcPolicies } from "./forkRpcPolicy.ts";

/** A file extension with its dot, lower-case: `.ts`. */
const LanguageServerFileExtension = Schema.String.check(
  Schema.isPattern(/^\.[a-z0-9][a-z0-9.+-]*$/),
  Schema.isMaxLength(32),
);

export const LanguageServerConfig = Schema.Struct({
  id: TrimmedNonEmptyString.check(Schema.isMaxLength(64)),
  name: TrimmedNonEmptyString.check(Schema.isMaxLength(128)),
  enabled: Schema.Boolean,
  /** A bare name runs the workspace's `node_modules/.bin` copy if it has one, else the one on PATH. */
  command: TrimmedNonEmptyString.check(Schema.isMaxLength(1024)),
  args: Schema.Array(Schema.String.check(Schema.isMaxLength(1024))),
  fileExtensions: Schema.Array(LanguageServerFileExtension).check(Schema.isMinLength(1)),
  /** The LSP language id per extension, where it is not the extension without its dot. */
  languageIds: Schema.optionalKey(Schema.Record(LanguageServerFileExtension, Schema.String)),
  initializationOptions: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});
export type LanguageServerConfig = typeof LanguageServerConfig.Type;

export const LanguageServerConfigs = Schema.Array(LanguageServerConfig);

const extensionOf = (path: string) => {
  const name = path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? null : name.slice(dot).toLowerCase();
};

/** The first enabled language server that handles a file, by its extension. */
export function languageServerForPath(
  configs: ReadonlyArray<LanguageServerConfig>,
  path: string,
): LanguageServerConfig | undefined {
  const extension = extensionOf(path);
  if (extension === null) return undefined;
  return configs.find((config) => config.enabled && config.fileExtensions.includes(extension));
}

/** The LSP language id a server is told a file has. */
export function languageServerLanguageId(config: LanguageServerConfig, path: string): string {
  const extension = extensionOf(path) ?? "";
  return config.languageIds?.[extension] ?? extension.slice(1);
}

/** Zero-based, with `character` in UTF-16 code units, as LSP and JavaScript strings count. */
export const LanguageServerPosition = Schema.Struct({
  line: NonNegativeInt,
  character: NonNegativeInt,
});

export const LanguageServerQueryInput = Schema.Struct({
  /** The workspace the language server runs in. */
  cwd: TrimmedNonEmptyString,
  /** Relative to `cwd`, or absolute. */
  path: TrimmedNonEmptyString,
  position: LanguageServerPosition,
  /**
   * The file's text as shown, when that is not the file on disk, such as a pull request's head.
   * The server sees it for this query only.
   */
  content: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(4 * 1024 * 1024))),
});
export type LanguageServerQueryInput = typeof LanguageServerQueryInput.Type;

export const LanguageServerLocation = Schema.Struct({
  /** Absolute, on the server's machine. */
  path: Schema.String,
  /** Relative to the query's `cwd`; absent for a file outside it, such as a dependency's. */
  relativePath: Schema.optionalKey(Schema.String),
  range: Schema.Struct({ start: LanguageServerPosition, end: LanguageServerPosition }),
  /** The text of the range's first line, trimmed and shortened. */
  preview: Schema.String,
});
export type LanguageServerLocation = typeof LanguageServerLocation.Type;

export const LanguageServerLocations = Schema.Struct({
  locations: Schema.Array(LanguageServerLocation),
  /** More locations were found than are returned. */
  truncated: Schema.Boolean,
  /** The server is still loading the project, so locations in other files may be missing. */
  loading: Schema.Boolean,
});
export type LanguageServerLocations = typeof LanguageServerLocations.Type;

export class LanguageServerNotConfiguredError extends Schema.TaggedError<LanguageServerNotConfiguredError>()(
  "LanguageServerNotConfiguredError",
  { path: Schema.String },
) {
  override get message() {
    return `No language server is set up for ${this.path}.`;
  }
}

export class LanguageServerNotFoundError extends Schema.TaggedError<LanguageServerNotFoundError>()(
  "LanguageServerNotFoundError",
  { serverId: Schema.String, command: Schema.String },
) {
  override get message() {
    return `The ${this.serverId} language server's command, ${this.command}, was not found in the workspace or on PATH.`;
  }
}

export class LanguageServerStartError extends Schema.TaggedError<LanguageServerStartError>()(
  "LanguageServerStartError",
  { serverId: Schema.String, cause: Schema.Defect() },
) {
  override get message() {
    return `The ${this.serverId} language server failed to start.`;
  }
}

export class LanguageServerRequestError extends Schema.TaggedError<LanguageServerRequestError>()(
  "LanguageServerRequestError",
  { serverId: Schema.String, method: Schema.String, cause: Schema.Defect() },
) {
  override get message() {
    return `The ${this.serverId} language server did not answer ${this.method}.`;
  }
}

export class LanguageServerFileReadError extends Schema.TaggedError<LanguageServerFileReadError>()(
  "LanguageServerFileReadError",
  { path: Schema.String, cause: Schema.Defect() },
) {
  override get message() {
    return `Failed to read ${this.path} for the language server.`;
  }
}

export const LanguageServerError = Schema.Union([
  LanguageServerNotConfiguredError,
  LanguageServerNotFoundError,
  LanguageServerStartError,
  LanguageServerRequestError,
  LanguageServerFileReadError,
]);
export type LanguageServerError = typeof LanguageServerError.Type;

// Its RPCs, combined with the other Nexus features' in forkRpc.ts.
export const LANGUAGE_SERVER_WS_METHODS = {
  languageServerDefinition: "languageServer.definition",
  languageServerReferences: "languageServer.references",
} as const;

const LanguageServerRpcError = Schema.Union([LanguageServerError, EnvironmentAuthorizationError]);

export const LANGUAGE_SERVER_RPCS = [
  Rpc.make(LANGUAGE_SERVER_WS_METHODS.languageServerDefinition, {
    payload: LanguageServerQueryInput,
    success: LanguageServerLocations,
    error: LanguageServerRpcError,
  }),
  Rpc.make(LANGUAGE_SERVER_WS_METHODS.languageServerReferences, {
    payload: LanguageServerQueryInput,
    success: LanguageServerLocations,
    error: LanguageServerRpcError,
  }),
] as const;

// A language server runs project code (tsserver plugins, build scripts), as a terminal does.
export const LANGUAGE_SERVER_RPC_POLICIES = {
  [LANGUAGE_SERVER_WS_METHODS.languageServerDefinition]: {
    scope: AuthTerminalOperateScope,
    guarded: true,
    aggregate: "workspace",
  },
  [LANGUAGE_SERVER_WS_METHODS.languageServerReferences]: {
    scope: AuthTerminalOperateScope,
    guarded: true,
    aggregate: "workspace",
  },
} as const satisfies NexusRpcPolicies<typeof LANGUAGE_SERVER_WS_METHODS>;
