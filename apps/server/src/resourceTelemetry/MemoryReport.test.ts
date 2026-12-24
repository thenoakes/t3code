import type { ResourceTelemetryProcess } from "@t3tools/contracts/resourceTelemetry";
import { ThreadId } from "@t3tools/contracts/baseSchemas";
import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";

import { buildMemoryReport, type MemoryReportInput } from "./MemoryReport.ts";
import { makeProcessOwners } from "./ProcessOwners.ts";

const SERVER = 100;
const MB = 1024 * 1024;
const at = DateTime.makeUnsafe(0);
const threadA = ThreadId.make("thread-a");

function process(
  pid: number,
  ppid: number,
  megabytes: number,
  extra: Partial<ResourceTelemetryProcess> = {},
): ResourceTelemetryProcess {
  return {
    identity: { pid, startTimeMs: 0 },
    ppid,
    childPids: [],
    depth: 0,
    name: `p${pid}`,
    command: `p${pid}`,
    status: "Running",
    category: pid === SERVER ? "server" : "server-child",
    cpuPercent: 0,
    cpuTimeMs: 0,
    residentBytes: megabytes * MB,
    peakResidentBytes: megabytes * MB,
    virtualBytes: 0,
    ioReadBytes: 0,
    ioWriteBytes: 0,
    ioReadBytesPerSecond: 0,
    ioWriteBytesPerSecond: 0,
    ioSemantics: "storage",
    runTimeMs: 0,
    firstSeenAt: at,
    lastSeenAt: at,
    ...extra,
  };
}

function report(input: Partial<MemoryReportInput> & Pick<MemoryReportInput, "processes">) {
  return buildMemoryReport({
    sampledAt: 1,
    serverPid: SERVER,
    owners: new Map(),
    surfaces: [],
    host: null,
    ...input,
  });
}

describe("buildMemoryReport", () => {
  it("gives a claimed process its whole subtree, largest owner first", () => {
    const owners = makeProcessOwners();
    owners.claim(200, { kind: "agent", threadId: threadA, provider: "claude" });
    owners.claim(300, { kind: "terminal", threadId: threadA, terminalId: "t1" });
    const result = report({
      owners: owners.snapshot(),
      processes: [
        process(SERVER, 1, 50),
        process(200, SERVER, 400),
        process(201, 200, 100),
        process(202, 201, 10),
        process(300, SERVER, 5),
      ],
    });

    expect(result.entries.map((entry) => [entry.owner.kind, entry.bytes / MB])).toEqual([
      ["agent", 510],
      ["app", 50],
      ["terminal", 5],
    ]);
    expect(result.entries[0]?.processCount).toBe(3);
    expect(result.totalBytes).toBe(565 * MB);
  });

  it("names renderers by the window or tab they show, and the rest of Electron as the app", () => {
    const result = report({
      surfaces: [
        { kind: "main-window", pid: 501 },
        { kind: "preview-tab", pid: 502, tabId: "tab-1", threadId: "thread-a" },
      ],
      processes: [
        process(500, 1, 100, { category: "electron-main" }),
        process(501, 500, 300, { category: "electron-renderer" }),
        process(502, 500, 200, { category: "electron-renderer" }),
        process(503, 500, 40, { category: "electron-gpu" }),
      ],
    });

    expect(result.entries.map((entry) => entry.owner)).toEqual([
      { kind: "app" },
      { kind: "preview-tab", tabId: "tab-1", threadId: "thread-a" },
    ]);
    expect(result.entries[0]?.processes.map((entry) => [entry.pid, entry.role])).toEqual([
      [501, "window"],
      [500, "electron"],
      [503, "electron"],
    ]);
  });

  it("groups unclaimed trees under the server's child they descend from", () => {
    const result = report({
      processes: [
        process(SERVER, 1, 1),
        process(600, SERVER, 20, { name: "git" }),
        process(601, 600, 30),
        process(700, SERVER, 5, { name: "rg" }),
      ],
    });

    expect(result.entries.map((entry) => [entry.owner, entry.bytes / MB])).toEqual([
      [{ kind: "unowned", rootPid: 600, name: "git" }, 50],
      [{ kind: "unowned", rootPid: 700, name: "rg" }, 5],
      [{ kind: "app" }, 1],
    ]);
  });

  it("survives a parent chain that loops", () => {
    const result = report({
      processes: [process(800, 801, 1), process(801, 800, 1)],
    });

    expect(result.entries).toHaveLength(2);
    expect(result.entries.every((entry) => entry.owner.kind === "unowned")).toBe(true);
  });

  it("measures footprint where the monitor read it and says resident otherwise", () => {
    const footprint = report({
      processes: [process(SERVER, 1, 10, { footprintBytes: 30 * MB }), process(900, SERVER, 7)],
    });
    expect(footprint.measure).toBe("footprint");
    expect(footprint.totalBytes).toBe(37 * MB);

    expect(report({ processes: [process(SERVER, 1, 10)] }).measure).toBe("resident");
  });

  it("lists at most eight processes per owner but counts them all", () => {
    const owners = makeProcessOwners();
    owners.claim(200, { kind: "agent", threadId: threadA, provider: "codex" });
    const children = Array.from({ length: 12 }, (_, index) => process(210 + index, 200, index + 1));
    const [entry] = report({
      owners: owners.snapshot(),
      processes: [process(200, SERVER, 100), ...children],
    }).entries;

    expect(entry?.processCount).toBe(13);
    expect(entry?.processes).toHaveLength(8);
    expect(entry?.processes[0]?.pid).toBe(200);
  });

  it("forgets a claim once released, but not a newer claim on a reused pid", () => {
    const owners = makeProcessOwners();
    const release = owners.claim(200, { kind: "agent", threadId: threadA, provider: "claude" });
    release();
    expect(owners.snapshot().has(200)).toBe(false);

    const stale = owners.claim(201, { kind: "agent", threadId: threadA, provider: "claude" });
    owners.claim(201, { kind: "terminal", threadId: threadA, terminalId: "t1" });
    stale();
    expect(owners.snapshot().get(201)?.kind).toBe("terminal");
  });
});
