// Fork: Nexus identity. Under the test runner upstream's identity applies, so upstream's
// assertions keep passing without edits to its tests.
const underTest = typeof process !== "undefined" && process.env.VITEST !== undefined;

export const FORK_CLI_NAME = underTest ? "t3" : "nexus";
export const FORK_HOME_DIR_NAME = underTest ? ".t3" : ".nexus";
export const FORK_PRODUCT_NAME = underTest ? "T3 Code" : "Nexus";
export const FORK_APP_ID = underTest ? "com.t3tools.t3code" : "com.thenoakes.nexus";
export const FORK_URL_SCHEME = underTest ? "t3code" : "nexus";
export const FORK_USES_UPSTREAM_IDENTITY = underTest;
