// Fork: Nexus's own version, shown to people. Upstream's manifest version stays the one that
// clients, servers and the database compare, so it must not be replaced by this.
// oxlint-disable-next-line effecttsgo/node-builtin-import -- Build configs resolve this before an Effect runtime exists.
import * as NodeChildProcess from "node:child_process";

export interface ForkBuild {
  readonly version: string;
  readonly commit: string;
}

/** A commit date (`2026-12-05`) as a valid semver version: `2026.12.5`. */
export const forkVersionOf = (commitDate: string) => commitDate.split("-").map(Number).join(".");

/** The checked-out commit's date and hash, or undefined without Git. */
export function resolveForkBuild(repoRoot: string): ForkBuild | undefined {
  try {
    const [date = "", commit = ""] = NodeChildProcess.execFileSync(
      "git",
      ["show", "-s", "--format=%cs %H", "HEAD"],
      { cwd: repoRoot, encoding: "utf8", stdio: "pipe" },
    )
      .trim()
      .split(" ");
    return /^\d{4}-\d{2}-\d{2}$/.test(date) ? { version: forkVersionOf(date), commit } : undefined;
  } catch {
    return undefined;
  }
}
