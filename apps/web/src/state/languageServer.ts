import { createLanguageServerEnvironmentAtoms } from "@t3tools/client-runtime/state/language-server";

import { connectionAtomRuntime } from "../connection/runtime";

export const languageServerEnvironment =
  createLanguageServerEnvironmentAtoms(connectionAtomRuntime);
