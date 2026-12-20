// Fork: Nexus folder environments.
import { createFolderEnvironmentAtoms } from "@t3tools/client-runtime/state/folderEnvironment";

import { connectionAtomRuntime } from "../connection/runtime";

export const folderEnvironment = createFolderEnvironmentAtoms(connectionAtomRuntime);
