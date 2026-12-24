// Fork: groups the process table by who it belongs to, for the memory indicator.
import {
  MEMORY_REPORT_PROCESS_LIMIT,
  type MemoryOwner,
  type MemoryProcessRole,
  type MemoryReport,
  type MemoryUsageEntry,
  type MemoryUsageProcess,
} from "@t3tools/contracts/forkMemoryReport";
import type {
  DesktopRendererSurface,
  HostMemorySnapshot,
  ResourceTelemetryProcess,
} from "@t3tools/contracts/resourceTelemetry";
import { ThreadId } from "@t3tools/contracts/baseSchemas";

import type { ClaimedOwner } from "./ProcessOwners.ts";

export interface MemoryReportInput {
  readonly sampledAt: number;
  readonly serverPid: number;
  readonly processes: ReadonlyArray<ResourceTelemetryProcess>;
  readonly owners: ReadonlyMap<number, ClaimedOwner>;
  readonly surfaces: ReadonlyArray<DesktopRendererSurface>;
  readonly host: HostMemorySnapshot | null;
}

const APP_ROLES: Partial<Record<ResourceTelemetryProcess["category"], MemoryProcessRole>> = {
  server: "server",
  "electron-main": "electron",
  "electron-renderer": "electron",
  "electron-gpu": "electron",
  "electron-utility": "electron",
  "resource-monitor": "monitor",
};

function ownerKey(owner: MemoryOwner): string {
  switch (owner.kind) {
    case "agent":
      return `agent:${owner.threadId}:${owner.provider}`;
    case "agent-server":
      return `agent-server:${owner.provider}`;
    case "terminal":
      return `terminal:${owner.threadId}:${owner.terminalId}`;
    case "preview-tab":
      return `preview-tab:${owner.tabId}`;
    case "app":
      return "app";
    case "unowned":
      return `unowned:${owner.rootPid}`;
  }
}

export function buildMemoryReport(input: MemoryReportInput): MemoryReport {
  const byPid = new Map(input.processes.map((process) => [process.identity.pid, process]));
  const surfaces = new Map(input.surfaces.map((surface) => [surface.pid, surface]));
  const measure = input.processes.some((process) => process.footprintBytes !== undefined)
    ? "footprint"
    : "resident";

  /** The nearest claimed process at or above this one, and the server's child it descends from. */
  const ancestry = (pid: number) => {
    let serverChild: ResourceTelemetryProcess | undefined;
    const seen = new Set<number>();
    for (let current = byPid.get(pid); current !== undefined;) {
      const currentPid = current.identity.pid;
      if (seen.has(currentPid)) break;
      seen.add(currentPid);
      const claimed = input.owners.get(currentPid);
      if (claimed !== undefined) return { claimed, serverChild };
      if (current.ppid === input.serverPid) serverChild = current;
      if (currentPid === input.serverPid) break;
      current = byPid.get(current.ppid);
    }
    return { claimed: undefined, serverChild };
  };

  const ownerOf = (
    process: ResourceTelemetryProcess,
  ): { readonly owner: MemoryOwner; readonly role?: MemoryProcessRole } => {
    const pid = process.identity.pid;
    const surface = surfaces.get(pid);
    if (surface?.kind === "preview-tab") {
      return {
        owner: {
          kind: "preview-tab",
          tabId: surface.tabId,
          ...(surface.threadId === undefined ? {} : { threadId: ThreadId.make(surface.threadId) }),
        },
      };
    }
    if (surface?.kind === "main-window") return { owner: { kind: "app" }, role: "window" };
    const appRole = APP_ROLES[process.category];
    if (appRole !== undefined) return { owner: { kind: "app" }, role: appRole };
    const { claimed, serverChild } = ancestry(pid);
    if (claimed !== undefined) return { owner: claimed };
    const root = serverChild ?? process;
    return { owner: { kind: "unowned", rootPid: root.identity.pid, name: root.name } };
  };

  const entries = new Map<
    string,
    { owner: MemoryOwner; bytes: number; processes: Array<MemoryUsageProcess> }
  >();
  for (const process of input.processes) {
    const bytes = process.footprintBytes ?? process.residentBytes;
    const { owner, role } = ownerOf(process);
    const key = ownerKey(owner);
    const entry = entries.get(key) ?? { owner, bytes: 0, processes: [] };
    entry.bytes += bytes;
    entry.processes.push({
      pid: process.identity.pid,
      name: process.name,
      bytes,
      ...(role === undefined ? {} : { role }),
    });
    entries.set(key, entry);
  }

  const sorted: Array<MemoryUsageEntry> = [...entries.values()]
    .map((entry) => ({
      owner: entry.owner,
      bytes: entry.bytes,
      processCount: entry.processes.length,
      processes: entry.processes
        .toSorted((left, right) => right.bytes - left.bytes)
        .slice(0, MEMORY_REPORT_PROCESS_LIMIT),
    }))
    .toSorted((left, right) => right.bytes - left.bytes);

  return {
    sampledAt: input.sampledAt,
    measure,
    totalBytes: sorted.reduce((total, entry) => total + entry.bytes, 0),
    entries: sorted,
    host: input.host,
  };
}
