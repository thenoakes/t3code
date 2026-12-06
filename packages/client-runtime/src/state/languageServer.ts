// Fork: Nexus code navigation.
import { WS_METHODS } from "@t3tools/contracts";
import type { Atom } from "effect/reactivity";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { createEnvironmentRpcCommand } from "./runtime.ts";

export function createLanguageServerEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  return {
    definition: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:language-server:definition",
      tag: WS_METHODS.languageServerDefinition,
    }),
    references: createEnvironmentRpcCommand(runtime, {
      label: "environment-command:language-server:references",
      tag: WS_METHODS.languageServerReferences,
    }),
  };
}
