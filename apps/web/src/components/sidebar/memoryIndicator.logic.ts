// Fork: pure helpers for the sidebar memory indicator.
import type { MemoryReport, MemoryUsageEntry } from "@t3tools/contracts/forkMemoryReport";

export type MemoryTone = "normal" | "warning" | "critical" | "unknown";

/**
 * Follows macOS's own pressure level. Swap in use says nothing: macOS grows swap as it needs it,
 * so it is nearly always close to what is available.
 */
export function memoryTone(report: MemoryReport): MemoryTone {
  return report.host?.pressure ?? "unknown";
}

export interface MemoryHostSummary {
  readonly totalBytes: number;
  readonly swapUsedBytes: number;
  /** Nexus's share of the machine's memory, 0 to 1. */
  readonly share: number;
}

export function memoryHostSummary(report: MemoryReport): MemoryHostSummary | null {
  const host = report.host;
  if (host === null || host.totalBytes <= 0) return null;
  return {
    totalBytes: host.totalBytes,
    swapUsedBytes: host.swapUsedBytes,
    share: Math.min(1, report.totalBytes / host.totalBytes),
  };
}

/** A stable key for an entry, for React and for remembering which rows are open. */
export function memoryEntryKey(entry: MemoryUsageEntry): string {
  const owner = entry.owner;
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

/** The thread whose right panel shows a browser tab, for tabs the desktop could not tie to one. */
export function threadKeyForPreviewTab(
  panelsByThreadKey: Readonly<
    Record<
      string,
      {
        readonly surfaces: ReadonlyArray<{
          readonly kind: string;
          readonly resourceId?: string | null;
        }>;
      }
    >
  >,
  tabId: string,
): string | null {
  for (const [threadKey, panel] of Object.entries(panelsByThreadKey)) {
    if (
      panel.surfaces.some((surface) => surface.kind === "preview" && surface.resourceId === tabId)
    ) {
      return threadKey;
    }
  }
  return null;
}
