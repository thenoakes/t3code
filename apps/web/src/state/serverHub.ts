// Fork: the Server hub tab's state and commands.
import { createServerHubEnvironmentAtoms } from "@t3tools/client-runtime/state/serverHub";

import { connectionAtomRuntime } from "../connection/runtime";

export const serverHubEnvironment = createServerHubEnvironmentAtoms(connectionAtomRuntime);
