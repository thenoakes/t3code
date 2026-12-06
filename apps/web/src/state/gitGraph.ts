// Fork: the Git graph panel's history queries.
import { createGitGraphEnvironmentAtoms } from "@t3tools/client-runtime/state/gitGraph";

import { connectionAtomRuntime } from "../connection/runtime";

export const gitGraphEnvironment = createGitGraphEnvironmentAtoms(connectionAtomRuntime);
