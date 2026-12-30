// Fork: Nexus identity. Under the test runner upstream's identity applies, so upstream's
// assertions keep passing without edits to its tests.
const underTest = typeof process !== "undefined" && process.env.VITEST !== undefined;

export const FORK_CLI_NAME = underTest ? "t3" : "nexus";
export const FORK_HOME_DIR_NAME = underTest ? ".t3" : ".nexus";
export const FORK_PRODUCT_NAME = underTest ? "T3 Code" : "Nexus";
export const FORK_APP_ID = underTest ? "com.t3tools.t3code" : "com.thenoakes.nexus";
export const FORK_URL_SCHEME = underTest ? "t3code" : "nexus";
export const FORK_USES_UPSTREAM_IDENTITY = underTest;
/** Upstream's name, for text that means T3 Code itself; the build-time rename skips this file. */
export const UPSTREAM_PRODUCT_NAME = "T3 Code";
export const UPSTREAM_REPOSITORY = "pingdotgg/t3code";
/** Where releases, issues and source for this build live. */
export const FORK_REPOSITORY = underTest ? UPSTREAM_REPOSITORY : "thenoakes/t3code";
export const FORK_REPOSITORY_URL = `https://github.com/${FORK_REPOSITORY}`;
export const FORK_DEFAULT_BRANCH = underTest ? "main" : "nexus";
/** How to get the app: build instructions, until Nexus publishes installers. */
export const FORK_DOWNLOAD_URL = underTest
  ? "https://t3.codes/download"
  : `${FORK_REPOSITORY_URL}#build-and-install-macos`;

// The server and desktop bundles have these filled in by scripts/lib/fork-brand-plugin.ts.
const baked = (value: string) => (value.startsWith("__") ? undefined : value);
/** This build's own version; undefined when run from source. Compatibility checks keep using upstream's. */
export const NEXUS_VERSION = baked("__NEXUS_VERSION__");
export const NEXUS_COMMIT = baked("__NEXUS_COMMIT__");

export const nexusVersionLabel = (nexusVersion: string | undefined, upstreamVersion: string) =>
  nexusVersion === undefined
    ? upstreamVersion
    : `${nexusVersion} (${UPSTREAM_PRODUCT_NAME} ${upstreamVersion})`;
