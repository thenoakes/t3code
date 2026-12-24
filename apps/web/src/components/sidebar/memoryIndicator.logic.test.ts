import type { MemoryReport } from "@t3tools/contracts/forkMemoryReport";
import { describe, expect, it } from "vite-plus/test";

import { memoryHostSummary, memoryTone, threadKeyForPreviewTab } from "./memoryIndicator.logic";

const GB = 1024 ** 3;

function report(input: Partial<MemoryReport>): MemoryReport {
  return {
    sampledAt: 0,
    measure: "footprint",
    totalBytes: 4 * GB,
    entries: [],
    host: null,
    ...input,
  };
}

describe("memory indicator", () => {
  it("follows macOS's pressure level, not swap, and is unknown without one", () => {
    const host = { totalBytes: 16 * GB, swapTotalBytes: 8 * GB, swapUsedBytes: 8 * GB };
    expect(memoryTone(report({ host: { ...host, pressure: "normal" } }))).toBe("normal");
    expect(memoryTone(report({ host: { ...host, pressure: "critical" } }))).toBe("critical");
    expect(memoryTone(report({ host: { ...host, pressure: null } }))).toBe("unknown");
    expect(memoryTone(report({}))).toBe("unknown");
  });

  it("gives the app's share of the machine and the swap in use", () => {
    expect(
      memoryHostSummary(
        report({
          host: { totalBytes: 16 * GB, swapTotalBytes: 0, swapUsedBytes: 0, pressure: null },
        }),
      ),
    ).toEqual({ totalBytes: 16 * GB, swapUsedBytes: 0, share: 0.25 });
    expect(memoryHostSummary(report({}))).toBeNull();
  });

  it("finds the thread whose right panel shows a browser tab", () => {
    const panels = {
      "env:thread-a": { surfaces: [{ kind: "terminal", resourceId: "tab-1" }] },
      "env:thread-b": { surfaces: [{ kind: "preview", resourceId: "tab-1" }] },
    };
    expect(threadKeyForPreviewTab(panels, "tab-1")).toBe("env:thread-b");
    expect(threadKeyForPreviewTab(panels, "tab-2")).toBeNull();
  });
});
