// Fork: the Server hub optional feature, whose HTTP API v1 is the only contract with the hub.
// Responses decode loosely, since a hub may add fields: what Nexus does not show is left out,
// which also keeps fields that change on every request out of the state sent to clients.
import * as Rpc from "effect/rpc/Rpc";
import * as Schema from "effect/Schema";
import { NonBlankString, PositiveInt } from "./baseSchemas.ts";
import {
  AuthTerminalOperateScope,
  AuthTerminalReadScope,
  EnvironmentAuthorizationError,
} from "./auth.ts";
import type { NexusRpcPolicies } from "./forkRpcPolicy.ts";

export const DEFAULT_SERVER_HUB_URL = "http://localhost:7244";
export const SERVER_HUB_MCP_SERVER_NAME = "server-hub";
export const SERVER_HUB_API_VERSION = 1;
/** What a hub's identity page posts when done, unless Settings names the hub's own. */
export const DEFAULT_SERVER_HUB_IDENTITY_MESSAGE_TYPE = "server-hub:identity";

/** Hub features Nexus uses; the hub lists the ones it has in `/api/info`. */
export const SERVER_HUB_FEATURES = ["identity", "events", "prepareWorktree"] as const;
export type ServerHubFeature = (typeof SERVER_HUB_FEATURES)[number];

export const ServerHubDefinition = Schema.Struct({
  key: Schema.String,
  name: Schema.String,
  urlName: Schema.optionalKey(Schema.String),
  env: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  envNotes: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  identity: Schema.optionalKey(Schema.Boolean),
});
export type ServerHubDefinition = typeof ServerHubDefinition.Type;

export const ServerHubIdentity = Schema.Struct({
  label: Schema.String,
  detail: Schema.optionalKey(Schema.NullOr(Schema.String)),
  /** Resource name of the impersonated user, e.g. `students/<uuid>`. */
  subject: Schema.optionalKey(Schema.NullOr(Schema.String)),
  /** `ok`, `expired`, `signed-out` or `unknown`; a newer hub may add others. */
  state: Schema.String,
  own: Schema.Boolean,
  chooseUrl: Schema.String,
});
export type ServerHubIdentity = typeof ServerHubIdentity.Type;

/** `failed` carries `error`; `installing` and `starting` are in progress. A hub may add others. */
export const SERVER_HUB_IN_PROGRESS_STATUSES: ReadonlySet<string> = new Set([
  "installing",
  "starting",
]);

export const ServerHubServer = Schema.Struct({
  id: Schema.String,
  definition: Schema.String,
  worktree: Schema.String,
  url: Schema.String,
  status: Schema.String,
  error: Schema.optionalKey(Schema.NullOr(Schema.String)),
  copy: Schema.optionalKey(Schema.NullOr(Schema.Int)),
  identity: Schema.optionalKey(Schema.NullOr(ServerHubIdentity)),
});
export type ServerHubServer = typeof ServerHubServer.Type;

export const ServerHubStatus = Schema.Struct({
  defaultRepo: Schema.optionalKey(Schema.NullOr(Schema.String)),
  definitions: Schema.Array(ServerHubDefinition),
  definitionErrors: Schema.optionalKey(Schema.Array(Schema.String)),
  running: Schema.Array(ServerHubServer),
  identity: Schema.optionalKey(Schema.NullOr(ServerHubIdentity)),
});
export type ServerHubStatus = typeof ServerHubStatus.Type;

/** What clients show: whether the hub answers, what it can do, and the latest snapshot. */
export const ServerHubState = Schema.Struct({
  enabled: Schema.Boolean,
  url: Schema.String,
  reachable: Schema.Boolean,
  /** Why the hub is unreachable, for the "not running" state. */
  error: Schema.NullOr(Schema.String),
  features: Schema.Array(Schema.String),
  status: Schema.NullOr(ServerHubStatus),
});
export type ServerHubState = typeof ServerHubState.Type;

export const SERVER_HUB_LOGS_MAX_LINES = 500;

export const SERVER_HUB_MARK_LETTERS_MAX = 3;

/** How Nexus draws one definition's tile, keyed by its `key`; a field left out stays automatic. */
export const ServerHubMark = Schema.Struct({
  definition: NonBlankString,
  letters: Schema.optionalKey(
    NonBlankString.check(Schema.isMaxLength(SERVER_HUB_MARK_LETTERS_MAX)),
  ),
  hue: Schema.optionalKey(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 359 }))),
});
export type ServerHubMark = typeof ServerHubMark.Type;

export const ServerHubMarks = Schema.Array(ServerHubMark).check(Schema.isMaxLength(500));

export const ServerHubDefinitionsInput = Schema.Struct({ worktree: NonBlankString });
export type ServerHubDefinitionsInput = typeof ServerHubDefinitionsInput.Type;

export const ServerHubStartInput = Schema.Struct({
  /** A definition's `key`. */
  name: NonBlankString,
  worktree: NonBlankString,
  /** Restarts this existing copy. */
  id: Schema.optionalKey(NonBlankString),
  env: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  install: Schema.optionalKey(Schema.Boolean),
  another: Schema.optionalKey(Schema.Boolean),
});
export type ServerHubStartInput = typeof ServerHubStartInput.Type;

export const ServerHubServerInput = Schema.Struct({ id: NonBlankString });
export type ServerHubServerInput = typeof ServerHubServerInput.Type;

export const ServerHubLogsInput = Schema.Struct({
  id: NonBlankString,
  lines: Schema.optionalKey(PositiveInt),
});
export type ServerHubLogsInput = typeof ServerHubLogsInput.Type;

export const ServerHubLogs = Schema.Struct({ logs: Schema.Array(Schema.String) });
export type ServerHubLogs = typeof ServerHubLogs.Type;

export const ServerHubDefinitions = Schema.Array(ServerHubDefinition);

export class ServerHubError extends Schema.TaggedError<ServerHubError>()("ServerHubError", {
  operation: Schema.String,
  detail: Schema.String,
}) {
  override get message(): string {
    return `Server hub ${this.operation} failed: ${this.detail}`;
  }
}

export const normalizeServerHubUrl = (url: string): string =>
  (url.trim() || DEFAULT_SERVER_HUB_URL).replace(/\/+$/, "");

/**
 * The settings that turn the feature on or off. Agents reach the hub through a normal MCP server
 * entry that this writes and removes, so a project or thread can still turn it off for itself.
 */
export const serverHubSettingsPatch = (enabled: boolean, url: string) => {
  const base = normalizeServerHubUrl(url);
  return {
    serverHubEnabled: enabled,
    serverHubUrl: base,
    mcpServers: {
      [SERVER_HUB_MCP_SERVER_NAME]: enabled
        ? { enabled: true, transport: { type: "http" as const, url: `${base}/mcp`, headers: [] } }
        : null,
    },
  };
};

// The tab's RPCs, combined with the other Nexus features' in forkRpc.ts.
export const SERVER_HUB_WS_METHODS = {
  serverHubSubscribe: "serverHub.subscribe",
  serverHubRefresh: "serverHub.refresh",
  serverHubDefinitions: "serverHub.definitions",
  serverHubStart: "serverHub.start",
  serverHubStop: "serverHub.stop",
  serverHubLogs: "serverHub.logs",
} as const;

const ServerHubRpcError = Schema.Union([ServerHubError, EnvironmentAuthorizationError]);

export const SERVER_HUB_RPCS = [
  Rpc.make(SERVER_HUB_WS_METHODS.serverHubSubscribe, {
    payload: Schema.Struct({}),
    success: ServerHubState,
    error: ServerHubRpcError,
    stream: true,
  }),
  Rpc.make(SERVER_HUB_WS_METHODS.serverHubRefresh, {
    payload: Schema.Struct({}),
    success: Schema.Void,
    error: ServerHubRpcError,
  }),
  Rpc.make(SERVER_HUB_WS_METHODS.serverHubDefinitions, {
    payload: ServerHubDefinitionsInput,
    success: ServerHubDefinitions,
    error: ServerHubRpcError,
  }),
  Rpc.make(SERVER_HUB_WS_METHODS.serverHubStart, {
    payload: ServerHubStartInput,
    success: ServerHubServer,
    error: ServerHubRpcError,
  }),
  Rpc.make(SERVER_HUB_WS_METHODS.serverHubStop, {
    payload: ServerHubServerInput,
    success: ServerHubServer,
    error: ServerHubRpcError,
  }),
  Rpc.make(SERVER_HUB_WS_METHODS.serverHubLogs, {
    payload: ServerHubLogsInput,
    success: ServerHubLogs,
    error: ServerHubRpcError,
  }),
] as const;

// Shows what dev servers run in a checkout, and starts and stops them, as a terminal would.
export const SERVER_HUB_RPC_POLICIES = {
  [SERVER_HUB_WS_METHODS.serverHubSubscribe]: {
    scope: AuthTerminalReadScope,
    aggregate: "workspace",
  },
  [SERVER_HUB_WS_METHODS.serverHubRefresh]: {
    scope: AuthTerminalReadScope,
    aggregate: "workspace",
  },
  [SERVER_HUB_WS_METHODS.serverHubDefinitions]: {
    scope: AuthTerminalReadScope,
    aggregate: "workspace",
  },
  [SERVER_HUB_WS_METHODS.serverHubLogs]: { scope: AuthTerminalReadScope, aggregate: "workspace" },
  [SERVER_HUB_WS_METHODS.serverHubStart]: {
    scope: AuthTerminalOperateScope,
    guarded: true,
    aggregate: "workspace",
  },
  [SERVER_HUB_WS_METHODS.serverHubStop]: {
    scope: AuthTerminalOperateScope,
    guarded: true,
    aggregate: "workspace",
  },
} as const satisfies NexusRpcPolicies<typeof SERVER_HUB_WS_METHODS>;
