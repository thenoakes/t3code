// Fork: the memory indicator's report, sampled only while a client is watching.
import type { MemoryReport } from "@t3tools/contracts/forkMemoryReport";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schedule from "effect/Schedule";
import * as Stream from "effect/Stream";

import * as DesktopTelemetryReceiver from "./DesktopTelemetryReceiver.ts";
import { buildMemoryReport } from "./MemoryReport.ts";
import * as ProcessOwners from "./ProcessOwners.ts";
import * as ResourceTelemetry from "./ResourceTelemetry.ts";

const REPORT_INTERVAL = "30 seconds";

export class MemoryReports extends Context.Service<
  MemoryReports,
  {
    /** Every subscriber shares one sampler, which runs only while someone is subscribed. */
    readonly reports: Stream.Stream<MemoryReport>;
  }
>()("t3/resourceTelemetry/MemoryReports") {}

const make = Effect.gen(function* () {
  const telemetry = yield* ResourceTelemetry.ResourceTelemetry;
  const desktop = yield* DesktopTelemetryReceiver.DesktopTelemetryReceiver;
  const owners = yield* ProcessOwners.ProcessOwners;

  const sample = Effect.gen(function* () {
    // A one-off sample, not the live stream: that samples every second for the diagnostics page.
    const snapshot = yield* telemetry.refresh.pipe(Effect.catch(() => telemetry.latest));
    const desktopSnapshot = yield* desktop.latest;
    return buildMemoryReport({
      sampledAt: yield* Clock.currentTimeMillis,
      serverPid: process.pid,
      processes: snapshot.processes,
      owners: owners.snapshot(),
      surfaces: Option.match(desktopSnapshot, {
        onNone: () => [],
        onSome: (latest) => latest.rendererSurfaces ?? [],
      }),
      host: snapshot.hostMemory ?? null,
    });
  });

  const reports = yield* Stream.fromEffectSchedule(sample, Schedule.spaced(REPORT_INTERVAL)).pipe(
    Stream.share({ capacity: 1, strategy: "sliding", replay: 1 }),
  );
  return MemoryReports.of({ reports });
});

export const layer: Layer.Layer<
  MemoryReports,
  never,
  ResourceTelemetry.ResourceTelemetry | DesktopTelemetryReceiver.DesktopTelemetryReceiver
> = Layer.effect(MemoryReports, make);
