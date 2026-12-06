import { describe, expect, it } from "vite-plus/test";

import { parseCommitDetails, parseLog, parseRefs } from "./GitGraph.ts";

const A = "a".repeat(40);
const B = "b".repeat(40);
const C = "c".repeat(40);

describe("parseRefs", () => {
  it("reads full decorations into kinds and short names", () => {
    expect(
      parseRefs(
        "HEAD -> refs/heads/main, tag: refs/tags/v1.0, refs/remotes/origin/main, refs/heads/feat/x",
      ),
    ).toEqual([
      { kind: "head", name: "main" },
      { kind: "tag", name: "v1.0" },
      { kind: "remote", name: "origin/main" },
      { kind: "branch", name: "feat/x" },
    ]);
  });

  it("keeps a detached HEAD and drops remote HEADs and unknown refs", () => {
    expect(parseRefs("HEAD, refs/remotes/origin/HEAD, refs/t3/checkpoints/abc")).toEqual([
      { kind: "head", name: "HEAD" },
    ]);
    expect(parseRefs("")).toEqual([]);
  });
});

describe("parseLog", () => {
  it("reads NUL-separated records, including empty subjects and root commits", () => {
    const stdout = [
      [
        B,
        `${A} ${C}`,
        "HEAD -> refs/heads/main",
        "Ada",
        "ada@example.com",
        "2026-01-02T00:00:00Z",
        "Cy",
        "cy@example.com",
        "2026-01-03T00:00:00Z",
        "Merge, x",
      ],
      [
        A,
        "",
        "",
        "Bo",
        "bo@example.com",
        "2026-01-01T00:00:00Z",
        "Bo",
        "bo@example.com",
        "2026-01-01T00:00:00Z",
        "",
      ],
    ]
      .map((fields) => `${fields.join("\0")}\0`)
      .join("");
    expect(parseLog(stdout)).toEqual([
      {
        hash: B,
        parents: [A, C],
        refs: [{ kind: "head", name: "main" }],
        author: "Ada",
        authorEmail: "ada@example.com",
        authoredAt: "2026-01-02T00:00:00Z",
        committer: "Cy",
        committerEmail: "cy@example.com",
        committedAt: "2026-01-03T00:00:00Z",
        subject: "Merge, x",
      },
      {
        hash: A,
        parents: [],
        refs: [],
        author: "Bo",
        authorEmail: "bo@example.com",
        authoredAt: "2026-01-01T00:00:00Z",
        committer: "Bo",
        committerEmail: "bo@example.com",
        committedAt: "2026-01-01T00:00:00Z",
        subject: "",
      },
    ]);
  });

  it("reads empty output as no commits", () => {
    expect(parseLog("")).toEqual([]);
  });
});

describe("parseCommitDetails", () => {
  it("keeps the whole message and trims its trailing newline", () => {
    const stdout = `${[
      B,
      A,
      "Ada",
      "ada@example.com",
      "2026-01-02T00:00:00Z",
      "Cy",
      "cy@example.com",
      "2026-01-03T00:00:00Z",
      "Subject\n\nBody line\n",
    ].join("\0")}\n`;
    expect(parseCommitDetails(stdout)).toEqual({
      hash: B,
      parents: [A],
      author: "Ada",
      authorEmail: "ada@example.com",
      authoredAt: "2026-01-02T00:00:00Z",
      committer: "Cy",
      committerEmail: "cy@example.com",
      committedAt: "2026-01-03T00:00:00Z",
      message: "Subject\n\nBody line",
    });
  });

  it("rejects output with missing fields", () => {
    expect(parseCommitDetails(`${B}\0${A}`)).toBeNull();
  });
});
