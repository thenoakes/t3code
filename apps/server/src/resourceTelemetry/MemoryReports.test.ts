import type {
  DesktopHostTelemetrySnapshot,
  ResourceTelemetryAggregate,
  ResourceTelemetryProcess,
  ResourceTelemetrySnapshot,
} from "@t3tools/contracts/resourceTelemetry";
import { describe, expect, it } from "@effect/vitest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Stream from "effect/Stream";

import * as DesktopTelemetryReceiver from "./DesktopTelemetryReceiver.ts";
import * as MemoryReports from "./MemoryReports.ts";
import * as ResourceTelemetry from "./ResourceTelemetry.ts";

const at = DateTime.makeUnsafe(0);
const MB = 1024 * 1024;

const aggregate: ResourceTelemetryAggregate = {
  processCount: 0,
  currentCpuPercent: 0,
  cpuTimeMs: 0,
  currentRssBytes: 0,
  peakRssBytes: 0,
  ioReadBytes: 0,
  ioWriteBytes: 0,
  ioReadBytesPerSecond: 0,
  ioWriteBytesPerSecond: 0,
  processStarts: 0,
  processExits: 0,
};

const sourceHealth = {
  status: "healthy",
  lastSampleAt: Option.none(),
  lastError: Option.none(),
} as const;

function renderer(pid: number, megabytes: number): ResourceTelemetryProcess {
  return {
    identity: { pid, startTimeMs: 0 },
    ppid: 1,
    childPids: [],
    depth: 0,
    name: `renderer-${pid}`,
    command: "renderer",
    status: "Running",
    category: "electron-renderer",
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
  };
}

const lastSnapshot: ResourceTelemetrySnapshot = {
  readAt: at,
  sampleIntervalMs: 0,
  processes: [renderer(41, 300), renderer(42, 200)],
  groups: { backend: aggregate, electron: aggregate, monitor: aggregate, allT3: aggregate },
  power: {
    source: "unknown",
    idle: "unknown",
    idleSeconds: null,
    locked: "unknown",
    suspended: false,
    onBattery: "unknown",
    lowPowerMode: "unknown",
    thermalState: "unknown",
    stale: false,
    updatedAt: at,
  },
  speedLimitPercent: Option.none(),
  attribution: { readAt: at, entries: [] },
  health: {
    native: sourceHealth,
    desktop: sourceHealth,
    sidecarVersion: Option.none(),
    sidecarPid: Option.none(),
    restartCount: 0,
    collectionDurationMicros: 0,
    scannedProcessCount: 0,
    retainedProcessCount: 0,
    inaccessibleProcessCount: 0,
  },
  hostMemory: { totalBytes: 16, swapTotalBytes: 0, swapUsedBytes: 0, pressure: "normal" },
};

const desktopSnapshot: DesktopHostTelemetrySnapshot = {
  version: 1,
  type: "desktopTelemetry",
  sequence: 1,
  sampledAtUnixMs: 0,
  electronPid: 1,
  power: { ...lastSnapshot.power, source: "electron-main" },
  speedLimitPercent: Option.none(),
  electronProcesses: [],
  rendererSurfaces: [
    { kind: "main-window", pid: 41 },
    { kind: "preview-tab", pid: 42, tabId: "tab-1" },
  ],
};

describe("MemoryReports", () => {
  it.effect("reports the last snapshot when a refresh fails, with the desktop's tabs", () =>
    Effect.gen(function* () {
      const report = yield* Effect.gen(function* () {
        const reports = yield* MemoryReports.MemoryReports;
        return yield* Stream.runHead(reports.reports);
      }).pipe(
        Effect.provide(
          MemoryReports.layer.pipe(
            Layer.provide(
              Layer.mergeAll(
                Layer.succeed(
                  ResourceTelemetry.ResourceTelemetry,
                  ResourceTelemetry.ResourceTelemetry.of({
                    refresh: Effect.fail(
                      new ResourceTelemetry.ResourceTelemetryRefreshFailed({
                        operation: "refresh",
                        cause: new Error("monitor down"),
                      }),
                    ),
                    latest: Effect.succeed(lastSnapshot),
                  } as unknown as ResourceTelemetry.ResourceTelemetry["Service"]),
                ),
                Layer.succeed(
                  DesktopTelemetryReceiver.DesktopTelemetryReceiver,
                  DesktopTelemetryReceiver.DesktopTelemetryReceiver.of({
                    latest: Effect.succeedSome(desktopSnapshot),
                  } as unknown as DesktopTelemetryReceiver.DesktopTelemetryReceiver["Service"]),
                ),
              ),
            ),
          ),
        ),
      );

      expect(Option.isSome(report)).toBe(true);
      if (Option.isNone(report)) return;
      expect(report.value.measure).toBe("resident");
      expect(report.value.host?.pressure).toBe("normal");
      expect(report.value.entries.map((entry) => [entry.owner, entry.bytes / MB])).toEqual([
        [{ kind: "app" }, 300],
        [{ kind: "preview-tab", tabId: "tab-1" }, 200],
      ]);
    }),
  );
});
