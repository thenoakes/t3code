// Fork: upstream's triage playbook, pointed at Nexus. Upstream's text stays as it is in
// triagePrompt.ts; this rewrites what an agent acts on, so reports about Nexus reach its own
// repository and never T3 Code's.
import {
  NEXUS_COMMIT,
  NEXUS_VERSION,
  UPSTREAM_PRODUCT_NAME,
  UPSTREAM_REPOSITORY,
} from "@t3tools/shared/forkBrand";

const NEXUS_REPOSITORY = "thenoakes/t3code";
// The step that fetches a newer playbook: the repository's copy is upstream's text.
const NEWER_PLAYBOOK_STEP = /^## 3\..*?(?=^## 4\.)/ms;

const NEXUS_STEP = `## 3. Know the fork

This build is Nexus, a personal fork of ${UPSTREAM_PRODUCT_NAME} (https://github.com/${UPSTREAM_REPOSITORY}).
This playbook is current; do not fetch another. Where Nexus differs:

- Server versions are those of the ${UPSTREAM_PRODUCT_NAME} release it is based on. The context file also
  gives the Nexus version and commit when known; check that commit out in the clone if you can.
- Nexus has no release tags. Clone \`nexus\`.
- Its command is \`nexus\`. Never suggest \`npx t3\` or T3's install script: they install
  ${UPSTREAM_PRODUCT_NAME}. Nexus updates by rebuilding from its checkout.
- In step 6, also search ${UPSTREAM_REPOSITORY} for a known cause or fix.
- File issues and comments in ${NEXUS_REPOSITORY} only, even when upstream code is at fault; say so
  in the issue.

`;

export const forkTriagePlaybook = (playbook: string) =>
  playbook
    .replaceAll(UPSTREAM_REPOSITORY, NEXUS_REPOSITORY)
    .replaceAll("`main`", "`nexus`")
    .replace(NEWER_PLAYBOOK_STEP, () => NEXUS_STEP);

/** Lines for the triage context file; empty when run from source. */
export const forkBuildFacts = () =>
  NEXUS_VERSION === undefined ? "" : `- Nexus version: ${NEXUS_VERSION} (commit ${NEXUS_COMMIT})\n`;
