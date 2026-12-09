// Fork: the Cleanup panel.
import { createRepoCleanupEnvironmentAtoms } from "@t3tools/client-runtime/state/repoCleanup";

import { connectionAtomRuntime } from "../connection/runtime";

export const repoCleanupEnvironment = createRepoCleanupEnvironmentAtoms(connectionAtomRuntime);
