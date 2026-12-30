// oxlint-disable effecttsgo/node-builtin-import -- reads the repository playbook synchronously to compare it with the bundled copy
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { assert, it } from "@effect/vitest";

import { forkTriagePlaybook } from "../fork/triagePlaybook.ts";
import { TRIAGE_PLAYBOOK } from "./triagePrompt.ts";

it("stays byte-identical to .github/triage/PLAYBOOK.md", () => {
  // Older releases fetch the repository playbook.
  const canonicalPath = NodePath.join(
    import.meta.dirname,
    "../../../../.github/triage/PLAYBOOK.md",
  );
  assert.equal(TRIAGE_PLAYBOOK, NodeFS.readFileSync(canonicalPath, "utf8"));
});

it("sends Nexus reports to the fork, never upstream", () => {
  const playbook = forkTriagePlaybook(TRIAGE_PLAYBOOK);
  const outsideForkStep = playbook.replace(/^## 3\. Know the fork.*?(?=^## 4\.)/ms, "");
  assert.notEqual(outsideForkStep, playbook);
  assert.notInclude(outsideForkStep, "pingdotgg");
  assert.notInclude(outsideForkStep, "raw.githubusercontent.com");
  assert.include(outsideForkStep, "repos/thenoakes/t3code --jq .node_id");
  assert.include(outsideForkStep, "https://github.com/thenoakes/t3code/issues/new");
  assert.include(outsideForkStep, "clone `nexus` instead");
});
