// Fork: the Server hub tab's state and commands.
import { WS_METHODS } from "@t3tools/contracts/rpc";
import type * as Atom from "effect/reactivity/Atom";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import {
  createEnvironmentRpcCommand,
  createEnvironmentRpcQueryAtomFamily,
  createEnvironmentRpcSubscriptionAtomFamily,
} from "./runtime.ts";

export function createServerHubEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    /** The hub's latest state; subscribed only while the tab or a badge is mounted. */
    state: createEnvironmentRpcSubscriptionAtomFamily(runtime, {
      label: "environment-data:server-hub:state",
      tag: WS_METHODS.serverHubSubscribe,
      idleTtlMs: 0,
    }),
    refresh: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:server-hub:refresh",
      tag: WS_METHODS.serverHubRefresh,
    }),
    definitions: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:server-hub:definitions",
      tag: WS_METHODS.serverHubDefinitions,
      staleTimeMs: 5_000,
      idleTtlMs: 0,
    }),
    /** Read again every 2 seconds while a drawer shows it. */
    logs: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:server-hub:logs",
      tag: WS_METHODS.serverHubLogs,
      staleTimeMs: 0,
      refreshIntervalMs: 2_000,
      idleTtlMs: 0,
    }),
    start: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:server-hub:start",
      tag: WS_METHODS.serverHubStart,
    }),
    stop: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:server-hub:stop",
      tag: WS_METHODS.serverHubStop,
    }),
  };
}
