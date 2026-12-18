// Fork: what is using memory, by owner, for the sidebar memory indicator.
import * as Rpc from "effect/rpc/Rpc";
import * as Schema from "effect/Schema";

import { NonNegativeInt, PositiveInt, ThreadId, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { AuthDiagnosticsReadScope, EnvironmentAuthorizationError } from "./auth.ts";
import type { NexusRpcPolicies } from "./forkRpcPolicy.ts";
import { HostMemorySnapshot } from "./resourceTelemetry.ts";

/** Who a group of processes belongs to. The first three are claimed when the server spawns them. */
export const MemoryOwner = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("agent"),
    threadId: ThreadId,
    provider: TrimmedNonEmptyString,
  }),
  /** An agent process several threads share. */
  Schema.Struct({ kind: Schema.Literal("agent-server"), provider: TrimmedNonEmptyString }),
  Schema.Struct({
    kind: Schema.Literal("terminal"),
    threadId: ThreadId,
    terminalId: TrimmedNonEmptyString,
  }),
  Schema.Struct({
    kind: Schema.Literal("preview-tab"),
    tabId: TrimmedNonEmptyString,
    threadId: Schema.optionalKey(ThreadId),
  }),
  /** The server, its windows and other Electron processes, and the resource monitor. */
  Schema.Struct({ kind: Schema.Literal("app") }),
  /** A process tree the server started that nothing claimed, named by its top process. */
  Schema.Struct({
    kind: Schema.Literal("unowned"),
    rootPid: PositiveInt,
    name: Schema.String,
  }),
]);
export type MemoryOwner = typeof MemoryOwner.Type;

/** What a process is within the app entry. */
export const MemoryProcessRole = Schema.Literals(["server", "window", "electron", "monitor"]);
export type MemoryProcessRole = typeof MemoryProcessRole.Type;

export const MemoryUsageProcess = Schema.Struct({
  pid: PositiveInt,
  name: Schema.String,
  bytes: NonNegativeInt,
  role: Schema.optionalKey(MemoryProcessRole),
});
export type MemoryUsageProcess = typeof MemoryUsageProcess.Type;

export const MemoryUsageEntry = Schema.Struct({
  owner: MemoryOwner,
  bytes: NonNegativeInt,
  processCount: NonNegativeInt,
  /** The largest processes, at most `MEMORY_REPORT_PROCESS_LIMIT`. */
  processes: Schema.Array(MemoryUsageProcess),
});
export type MemoryUsageEntry = typeof MemoryUsageEntry.Type;

export const MEMORY_REPORT_PROCESS_LIMIT = 8;

export const MemoryReport = Schema.Struct({
  sampledAt: NonNegativeInt,
  /**
   * `footprint` counts compressed and swapped-out pages, as Activity Monitor does, and falls back to
   * resident size for a process it could not read. `resident` is resident size throughout.
   */
  measure: Schema.Literals(["footprint", "resident"]),
  totalBytes: NonNegativeInt,
  /** Largest first. */
  entries: Schema.Array(MemoryUsageEntry),
  host: Schema.NullOr(HostMemorySnapshot),
});
export type MemoryReport = typeof MemoryReport.Type;

// Its RPC, combined with the other Nexus features' in forkRpc.ts.
export const MEMORY_REPORT_WS_METHODS = { subscribeMemoryReport: "subscribeMemoryReport" } as const;

export const MEMORY_REPORT_RPCS = [
  // Every 30 seconds while subscribed.
  Rpc.make(MEMORY_REPORT_WS_METHODS.subscribeMemoryReport, {
    payload: Schema.Struct({}),
    success: MemoryReport,
    error: EnvironmentAuthorizationError,
    stream: true,
  }),
] as const;

// Reads the same process table as diagnostics.
export const MEMORY_REPORT_RPC_POLICIES = {
  [MEMORY_REPORT_WS_METHODS.subscribeMemoryReport]: {
    scope: AuthDiagnosticsReadScope,
    aggregate: "server",
  },
} as const satisfies NexusRpcPolicies<typeof MEMORY_REPORT_WS_METHODS>;
