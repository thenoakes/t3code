// Fork: the GitHub tab.
import { createGithubRunsEnvironmentAtoms } from "@t3tools/client-runtime/state/githubRuns";

import { connectionAtomRuntime } from "../connection/runtime";

export const githubRunsEnvironment = createGithubRunsEnvironmentAtoms(connectionAtomRuntime);
