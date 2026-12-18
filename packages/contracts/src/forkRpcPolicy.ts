// Fork: how each Nexus RPC is authorized and traced, declared beside the RPC in its feature's
// contract file and combined in forkRpc.ts.
import type { AuthEnvironmentScope } from "./auth.ts";

export interface NexusRpcPolicy {
  /** The scope the server requires (RPC_REQUIRED_SCOPES). */
  readonly scope: AuthEnvironmentScope;
  /** Clients also check the scope before offering the action (CLIENT_GUARDED_RPC_SCOPES). */
  readonly guarded?: true;
  /** The group its traces are counted under (RpcInstrumentation's RPC_AGGREGATES). */
  readonly aggregate: "git" | "review" | "server" | "workspace";
}

/** One policy for every method of a feature. */
export type NexusRpcPolicies<Methods extends Readonly<Record<string, string>>> = Readonly<
  Record<Methods[keyof Methods], NexusRpcPolicy>
>;
