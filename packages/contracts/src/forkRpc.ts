// Fork: every RPC Nexus adds. Each feature declares its methods, RPCs and policies in its own
// contract file; upstream's method list, RPC group, permission and instrumentation tables each take
// these in one line, so a new Nexus RPC touches no upstream file.
import {
  FOLDER_ENVIRONMENT_RPC_POLICIES,
  FOLDER_ENVIRONMENT_RPCS,
  FOLDER_ENVIRONMENT_WS_METHODS,
} from "./folderEnvironment.ts";
import { GIT_GRAPH_RPC_POLICIES, GIT_GRAPH_RPCS, GIT_GRAPH_WS_METHODS } from "./gitGraph.ts";
import {
  GITHUB_RUNS_RPC_POLICIES,
  GITHUB_RUNS_RPCS,
  GITHUB_RUNS_WS_METHODS,
} from "./githubRuns.ts";
import {
  LANGUAGE_SERVER_RPC_POLICIES,
  LANGUAGE_SERVER_RPCS,
  LANGUAGE_SERVER_WS_METHODS,
} from "./languageServer.ts";
import {
  MEMORY_REPORT_RPC_POLICIES,
  MEMORY_REPORT_RPCS,
  MEMORY_REPORT_WS_METHODS,
} from "./forkMemoryReport.ts";
import {
  REPO_CLEANUP_RPC_POLICIES,
  REPO_CLEANUP_RPCS,
  REPO_CLEANUP_WS_METHODS,
} from "./repoCleanup.ts";
import { SERVER_HUB_RPC_POLICIES, SERVER_HUB_RPCS, SERVER_HUB_WS_METHODS } from "./serverHub.ts";
import {
  SIGN_IN_CHECKS_RPC_POLICIES,
  SIGN_IN_CHECKS_RPCS,
  SIGN_IN_CHECKS_WS_METHODS,
} from "./signInChecks.ts";

export const NEXUS_WS_METHODS = {
  ...GIT_GRAPH_WS_METHODS,
  ...GITHUB_RUNS_WS_METHODS,
  ...REPO_CLEANUP_WS_METHODS,
  ...SERVER_HUB_WS_METHODS,
  ...SIGN_IN_CHECKS_WS_METHODS,
  ...LANGUAGE_SERVER_WS_METHODS,
  ...MEMORY_REPORT_WS_METHODS,
  ...FOLDER_ENVIRONMENT_WS_METHODS,
} as const;
export type NexusWsMethod = (typeof NEXUS_WS_METHODS)[keyof typeof NEXUS_WS_METHODS];

export const NEXUS_RPCS = [
  ...GIT_GRAPH_RPCS,
  ...GITHUB_RUNS_RPCS,
  ...REPO_CLEANUP_RPCS,
  ...SERVER_HUB_RPCS,
  ...SIGN_IN_CHECKS_RPCS,
  ...LANGUAGE_SERVER_RPCS,
  ...MEMORY_REPORT_RPCS,
  ...FOLDER_ENVIRONMENT_RPCS,
] as const;

const NEXUS_RPC_POLICIES = {
  ...GIT_GRAPH_RPC_POLICIES,
  ...GITHUB_RUNS_RPC_POLICIES,
  ...REPO_CLEANUP_RPC_POLICIES,
  ...SERVER_HUB_RPC_POLICIES,
  ...SIGN_IN_CHECKS_RPC_POLICIES,
  ...LANGUAGE_SERVER_RPC_POLICIES,
  ...MEMORY_REPORT_RPC_POLICIES,
  ...FOLDER_ENVIRONMENT_RPC_POLICIES,
} as const;
type Policies = typeof NEXUS_RPC_POLICIES;

const policyEntries = Object.entries(NEXUS_RPC_POLICIES);

export const NEXUS_RPC_REQUIRED_SCOPES = Object.fromEntries(
  policyEntries.map(([method, policy]) => [method, policy.scope]),
) as { readonly [K in keyof Policies]: Policies[K]["scope"] };

export const NEXUS_CLIENT_GUARDED_RPC_SCOPES = Object.fromEntries(
  policyEntries.flatMap(([method, policy]) =>
    "guarded" in policy && policy.guarded ? [[method, policy.scope]] : [],
  ),
) as {
  readonly [
    K in keyof Policies as Policies[K] extends { readonly guarded: true } ? K : never
  ]: Policies[K]["scope"];
};

export const NEXUS_RPC_AGGREGATES = Object.fromEntries(
  policyEntries.map(([method, policy]) => [method, policy.aggregate]),
) as { readonly [K in keyof Policies]: Policies[K]["aggregate"] };
