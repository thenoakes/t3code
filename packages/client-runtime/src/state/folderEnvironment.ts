// Fork: Nexus folder environments. What a thread folder's shell setup changes for its agents.
import { WS_METHODS } from "@t3tools/contracts";
import type { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { createEnvironmentRpcCommand, createEnvironmentRpcQueryAtomFamily } from "./runtime.ts";

export function createFolderEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    state: createEnvironmentRpcQueryAtomFamily(runtime, {
      label: "environment-data:folder-environment:state",
      tag: WS_METHODS.folderEnvironmentState,
    }),
    refresh: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:folder-environment:refresh",
      tag: WS_METHODS.folderEnvironmentRefresh,
    }),
  };
}
