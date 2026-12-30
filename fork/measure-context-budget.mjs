// Sets agentContextBudget.json to what AgentContextBudget.test.ts measures. The measurement lives
// inside that upstream test, so this reads it from the failure diff rather than editing the test.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeUtil from "node:util";

const file = "apps/server/src/provider/agentContextBudget.json";
const test = "src/provider/AgentContextBudget.test.ts";

const runTest = () => {
  const result = NodeChildProcess.spawnSync("vp", ["test", "run", test], {
    cwd: "apps/server",
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1" },
  });
  if (result.error) throw result.error;
  return {
    passed: result.status === 0,
    output: NodeUtil.stripVTControlCharacters(`${result.stdout}\n${result.stderr}`),
  };
};

const first = runTest();
if (first.passed) {
  console.log("Agent context budget already matches.");
  process.exit(0);
}

const budget = JSON.parse(NodeFS.readFileSync(file, "utf8"));
let changed = false;
for (const [, key, value] of first.output.matchAll(/^\s*\+\s+"?(\w+Bytes)"?: (\d+),?$/gm)) {
  if (!(key in budget) || budget[key] === Number(value)) continue;
  console.log(`${key}: ${budget[key]} -> ${value}`);
  budget[key] = Number(value);
  changed = true;
}
if (changed) NodeFS.writeFileSync(file, `${JSON.stringify(budget, null, 2)}\n`);

const second = changed ? runTest() : first;
if (!second.passed) {
  console.error(second.output);
  console.error(`Could not set ${file} from the test's output; see the failure above.`);
  process.exit(1);
}
