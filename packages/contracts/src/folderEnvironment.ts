// Fork: Nexus folder environments. What the user's login shell changes when it starts in a
// folder (version managers such as mise, fnm or nvm), applied to agents and language servers there.
import * as Rpc from "effect/rpc/Rpc";
import * as Schema from "effect/Schema";
import { TrimmedNonEmptyString } from "./baseSchemas.ts";
import { AuthTerminalOperateScope, EnvironmentAuthorizationError } from "./auth.ts";
import type { NexusRpcPolicies } from "./forkRpcPolicy.ts";

export const FolderEnvironmentStatus = Schema.Literals([
  "ready",
  "timedOut",
  "failed",
  /** The platform or the user's shell is one the capture does not support. */
  "unsupported",
  /** Folder environments are turned off. */
  "off",
]);
export type FolderEnvironmentStatus = typeof FolderEnvironmentStatus.Type;

export const FolderEnvironmentState = Schema.Struct({
  status: FolderEnvironmentStatus,
  /** Epoch milliseconds of the capture this describes. */
  capturedAt: Schema.optionalKey(Schema.Number),
  /** Folders put first on PATH here, in order. */
  pathAdded: Schema.Array(Schema.String),
  /** Folders taken off PATH here. */
  pathRemoved: Schema.Array(Schema.String),
  /** Names of the other variables set or changed here; values are not sent, as they can be secret. */
  variables: Schema.Array(Schema.String),
  /** Why a capture failed. */
  message: Schema.optionalKey(Schema.String),
});
export type FolderEnvironmentState = typeof FolderEnvironmentState.Type;

export const FolderEnvironmentInput = Schema.Struct({ cwd: TrimmedNonEmptyString });
export type FolderEnvironmentInput = typeof FolderEnvironmentInput.Type;

// Its RPCs, combined with the other Nexus features' in forkRpc.ts.
export const FOLDER_ENVIRONMENT_WS_METHODS = {
  folderEnvironmentState: "folderEnvironment.state",
  folderEnvironmentRefresh: "folderEnvironment.refresh",
} as const;

export const FOLDER_ENVIRONMENT_RPCS = [
  Rpc.make(FOLDER_ENVIRONMENT_WS_METHODS.folderEnvironmentState, {
    payload: FolderEnvironmentInput,
    success: FolderEnvironmentState,
    error: EnvironmentAuthorizationError,
  }),
  Rpc.make(FOLDER_ENVIRONMENT_WS_METHODS.folderEnvironmentRefresh, {
    payload: FolderEnvironmentInput,
    success: FolderEnvironmentState,
    error: EnvironmentAuthorizationError,
  }),
] as const;

// A capture runs the user's shell startup in the folder, as opening a terminal there does.
export const FOLDER_ENVIRONMENT_RPC_POLICIES = {
  // A query, which clients cannot guard; the chip checks the scope itself.
  [FOLDER_ENVIRONMENT_WS_METHODS.folderEnvironmentState]: {
    scope: AuthTerminalOperateScope,
    aggregate: "workspace",
  },
  [FOLDER_ENVIRONMENT_WS_METHODS.folderEnvironmentRefresh]: {
    scope: AuthTerminalOperateScope,
    guarded: true,
    aggregate: "workspace",
  },
} as const satisfies NexusRpcPolicies<typeof FOLDER_ENVIRONMENT_WS_METHODS>;
