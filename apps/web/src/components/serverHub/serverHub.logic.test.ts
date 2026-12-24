// Fork: the Server hub tab's pure logic.
import type { ServerHubServer, ServerHubState } from "@t3tools/contracts/serverHub";
import { describe, expect, it } from "vite-plus/test";

import {
  envFromText,
  serverHubBadgeKey,
  envToText,
  hiddenRowCount,
  resolveServerMark,
  serverHubRows,
  serverHue,
  startOptionsRequest,
  withServerMark,
  worktreeName,
} from "./serverHub.logic";

const server = (overrides: Partial<ServerHubServer>): ServerHubServer => ({
  id: "app-1",
  definition: "app",
  worktree: "/repo/a",
  url: "http://app-1.localhost:7244",
  status: "ready",
  ...overrides,
});

const status = (running: ReadonlyArray<ServerHubServer>) =>
  ({
    definitions: [{ key: "app", name: "Web app", env: { API_URL: "http://api" } }],
    running,
  }) as NonNullable<ServerHubState["status"]>;

describe("serverHubRows", () => {
  const running = [
    server({}),
    server({ id: "app-1-2", copy: 2, status: "starting" }),
    server({ id: "x", definition: "gone", worktree: "/repo/b/", status: "failed" }),
  ];

  it("keeps one checkout's servers, naming copies and progress", () => {
    const rows = serverHubRows(status(running), "/repo/a/", false);
    expect(rows.map((row) => [row.name, row.copy, row.inProgress, row.failed])).toEqual([
      ["Web app", null, false, false],
      ["Web app", "#2", true, false],
    ]);
  });

  it("shows every checkout, and a definition the hub dropped by its key", () => {
    const rows = serverHubRows(status(running), "/repo/a", true);
    expect(rows.map((row) => row.name)).toEqual(["Web app", "Web app", "gone"]);
    expect(rows[2]?.failed).toBe(true);
    expect(hiddenRowCount(status(running), "/repo/a")).toBe(1);
  });
});

describe("start options", () => {
  const definition = { key: "app", name: "Web app", env: { API_URL: "http://api" } };

  it("sends nothing when the options are the defaults", () => {
    expect(
      startOptionsRequest(definition, {
        envText: envToText(definition.env),
        install: true,
        another: false,
      }),
    ).toEqual({});
  });

  it("sends the env once it differs, and the flags that are set", () => {
    expect(
      startOptionsRequest(definition, {
        envText: "API_URL=http://other\nDEBUG=1",
        install: false,
        another: true,
      }),
    ).toEqual({ env: { API_URL: "http://other", DEBUG: "1" }, install: false, another: true });
  });

  it("reads KEY=value lines, skipping comments and lines without a key", () => {
    expect(envFromText("# note\nA=1\n\n=bad\nnoequals\nB = two = 2 ")).toEqual({
      A: "1",
      B: "two = 2",
    });
  });
});

it("names a checkout by its folder", () => {
  expect(worktreeName("/Users/me/repo-wt/")).toBe("repo-wt");
});

describe("serverHubBadgeKey", () => {
  const state = (running: ReadonlyArray<ServerHubServer>) =>
    ({ status: status(running) }) as ServerHubState;

  it("counts a checkout's servers with how many failed and are in progress", () => {
    const running = [
      server({}),
      server({ id: "b", status: "starting" }),
      server({ id: "c", status: "failed" }),
      server({ id: "d", worktree: "/repo/other" }),
    ];
    expect(serverHubBadgeKey(state(running), "/repo/a")).toBe("3:1:1");
  });

  it("is empty with nothing to say", () => {
    expect(serverHubBadgeKey(state([server({})]), "/repo/none")).toBe("");
    expect(serverHubBadgeKey(null, "/repo/a")).toBe("");
    expect(serverHubBadgeKey(state([server({})]), null)).toBe("");
  });
});

describe("server marks", () => {
  it("falls back per field, and drops an entry once nothing is chosen", () => {
    const marks = withServerMark([], "maths", { letters: " tp-3!x ", hue: null });
    expect(marks).toEqual([{ definition: "maths", letters: "TP3" }]);
    expect(resolveServerMark(marks, "maths", "Maths teacher")).toEqual({
      letters: "TP3",
      hue: serverHue("maths"),
    });
    expect(resolveServerMark(marks, "reader", "Reader offline").letters).toBe("RO");
    expect(withServerMark(marks, "maths", { letters: "", hue: null })).toEqual([]);
  });
});
