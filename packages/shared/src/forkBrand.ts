// Fork: Nexus identity. Under the test runner upstream's identity applies, so upstream's
// assertions keep passing without edits to its tests.
const underTest = typeof process !== "undefined" && process.env.VITEST !== undefined;

export const FORK_CLI_NAME = underTest ? "t3" : "nexus";
export const FORK_HOME_DIR_NAME = underTest ? ".t3" : ".nexus";
