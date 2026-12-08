import type { GitGraphCommit } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  collapseMerges,
  commitDateLabel,
  continuesFrom,
  joinPages,
  layoutGraph,
  refLabels,
  stepSelection,
} from "./gitGraph.logic";

const commit = (hash: string, parents: string[] = []): GitGraphCommit => ({
  hash,
  parents,
  refs: [],
  author: "Ada",
  authorEmail: "ada@example.com",
  authoredAt: "2026-01-01T00:00:00Z",
  committer: "Ada",
  committerEmail: "ada@example.com",
  committedAt: "2026-01-01T00:00:00Z",
  subject: hash,
});

const page = (...hashes: string[]) => ({
  commits: hashes.map((hash) => commit(hash)),
  hasMore: true,
});

describe("layoutGraph", () => {
  it("keeps a straight history in one column and colour", () => {
    const { rows, columns } = layoutGraph([commit("c", ["b"]), commit("b", ["a"]), commit("a")]);
    expect(rows.map((row) => [row.column, row.color])).toEqual([
      [0, 0],
      [0, 0],
      [0, 0],
    ]);
    expect(rows[0]!.incoming).toEqual([]);
    expect(rows[1]!.incoming).toEqual([{ column: 0, color: 0 }]);
    expect(rows[2]!.outgoing).toEqual([]);
    expect(columns).toBe(1);
  });

  it("draws a merge to each parent and joins both lines at the fork point", () => {
    // m merges f into main; f and b both come from a.
    const { rows } = layoutGraph([
      commit("m", ["b", "f"]),
      commit("f", ["a"]),
      commit("b", ["a"]),
      commit("a"),
    ]);
    expect(rows[0]!.outgoing).toEqual([
      { column: 0, color: 0 },
      { column: 1, color: 1 },
    ]);
    expect(rows[1]).toMatchObject({ column: 1, color: 1, passing: [{ column: 0, color: 0 }] });
    expect(rows[2]).toMatchObject({ column: 0, color: 0, passing: [{ column: 1, color: 1 }] });
    expect(rows[3]!.column).toBe(0);
    expect(rows[3]!.incoming).toEqual([
      { column: 0, color: 0 },
      { column: 1, color: 1 },
    ]);
  });

  it("joins a merged branch that is already on screen without a new column", () => {
    // t is a tip of its own; m then merges t's parent x, which t's line already runs to.
    const { rows, columns } = layoutGraph([
      commit("t", ["x"]),
      commit("m", ["b", "x"]),
      commit("x", ["a"]),
      commit("b", ["a"]),
      commit("a"),
    ]);
    expect(rows[1]!.column).toBe(1);
    expect(rows[1]!.outgoing).toEqual([
      { column: 1, color: 1 },
      { column: 0, color: 0 },
    ]);
    expect(columns).toBe(2);
  });

  it("reuses freed columns", () => {
    const { rows } = layoutGraph([
      commit("t1", ["a"]),
      commit("a"),
      commit("t2", ["b"]),
      commit("b"),
    ]);
    expect(rows.map((row) => row.column)).toEqual([0, 0, 0, 0]);
    expect(rows[2]!.color).not.toBe(rows[0]!.color);
  });

  it("breaks off the line whose commit is furthest away and resumes it there", () => {
    const { rows, columns } = layoutGraph(
      [commit("t1", ["far"]), commit("t2", ["near"]), commit("near"), commit("far")],
      undefined,
      1,
    );
    expect(columns).toBe(1);
    expect(rows[1]!.parked).toEqual([{ column: 0, color: 0, fromNode: false }]);
    expect(rows[1]!.column).toBe(0);
    expect(rows[3]!.resumed).toEqual([{ color: 0 }]);
    expect(rows[3]!.color).toBe(0);
  });

  it("continues open lines into the next page", () => {
    const first = layoutGraph([commit("m", ["b", "f"]), commit("f", ["a"])]);
    const next = layoutGraph([commit("b", ["a"]), commit("a")], first.state);
    expect(next.rows[0]).toMatchObject({ column: 0, color: 0 });
    expect(next.rows[1]!.incoming).toHaveLength(2);
    expect(next.state.lanes).toEqual([]);
  });
});

describe("collapseMerges", () => {
  // m merges f2 -> f1 (branched from a) into main's b.
  const history = [
    commit("m", ["b", "f2"]),
    commit("f2", ["f1"]),
    commit("b", ["a"]),
    commit("f1", ["a"]),
    commit("a"),
  ];
  const hashes = (commits: ReadonlyArray<GitGraphCommit>) => commits.map((entry) => entry.hash);

  it("hides what a collapsed merge brought in and drops its edge", () => {
    const shown = collapseMerges(history, new Set(["m"]));
    expect(hashes(shown)).toEqual(["m", "b", "a"]);
    expect(shown[0]!.parents).toEqual(["b"]);
  });

  it("keeps merged-in history that another shown branch still uses", () => {
    const withTip = [commit("t", ["f1"]), ...history];
    const shown = collapseMerges(withTip, new Set(["m"]));
    expect(hashes(shown)).toEqual(["t", "m", "b", "f1", "a"]);
    expect(shown[1]!.parents).toEqual(["b"]);
  });

  it("hides nested merges with the outer one and leaves everything shown when none collapse", () => {
    const nested = [
      commit("m", ["b", "n"]),
      commit("n", ["x", "y"]),
      commit("x", ["a"]),
      commit("y", ["a"]),
      commit("b", ["a"]),
      commit("a"),
    ];
    expect(hashes(collapseMerges(nested, new Set(["m"])))).toEqual(["m", "b", "a"]);
    expect(hashes(collapseMerges(nested, new Set()))).toEqual(hashes(nested));
  });

  it("drops the edge when the merged-in history is not loaded yet", () => {
    const shown = collapseMerges([commit("m", ["b", "far"]), commit("b")], new Set(["m"]));
    expect(shown[0]!.parents).toEqual(["b"]);
  });
});

describe("refLabels", () => {
  it("merges tracking branches into their local label, keeps worktrees and sorts by kind", () => {
    expect(
      refLabels([
        { kind: "tag", name: "v1" },
        { kind: "remote", name: "origin/main" },
        { kind: "remote", name: "origin/other" },
        { kind: "branch", name: "feat", worktreePath: "/wt/feat" },
        { kind: "head", name: "main" },
      ]),
    ).toEqual([
      { kind: "head", name: "main", remotes: ["origin"], worktreePath: null },
      { kind: "branch", name: "feat", remotes: [], worktreePath: "/wt/feat" },
      { kind: "remote", name: "origin/other", remotes: [], worktreePath: null },
      { kind: "tag", name: "v1", remotes: [], worktreePath: null },
    ]);
  });
});

describe("paging", () => {
  it("joins pages that overlap by one commit and stops at the first that does not", () => {
    const first = page("a", "b");
    const second = page("b", "c");
    const moved = page("x", "y");
    expect(continuesFrom(first, second)).toBe(true);
    expect(continuesFrom(second, moved)).toBe(false);
    expect(joinPages(first, [second, moved])).toEqual([first, second]);
  });
});

describe("stepSelection", () => {
  it("moves within bounds and starts from an edge", () => {
    const hashes = ["a", "b", "c"];
    expect(stepSelection(hashes, null, 1)).toBe("a");
    expect(stepSelection(hashes, null, -1)).toBe("c");
    expect(stepSelection(hashes, "b", 1)).toBe("c");
    expect(stepSelection(hashes, "c", 1)).toBe("c");
    expect(stepSelection(hashes, "a", -1)).toBe("a");
    expect(stepSelection([], "a", 1)).toBeNull();
  });
});

describe("commitDateLabel", () => {
  const now = Date.parse("2026-06-15T12:00:00Z");
  it("uses short relative units, then the date", () => {
    expect(commitDateLabel("2026-06-15T11:55:00Z", now, "en-GB")).toBe("5m");
    expect(commitDateLabel("2026-06-15T09:00:00Z", now, "en-GB")).toBe("3h");
    expect(commitDateLabel("2026-06-13T12:00:00Z", now, "en-GB")).toBe("2d");
    expect(commitDateLabel("2026-03-12T12:00:00Z", now, "en-GB")).toBe("12 Mar");
    expect(commitDateLabel("2024-03-12T12:00:00Z", now, "en-GB")).toBe("Mar 2024");
  });
});
