// Fork: what is using memory on this machine, by thread, terminal, tab and the app itself.
import { useAtomValue } from "@effect/atom-react";
import { parseScopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import { AuthDiagnosticsReadScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type {
  MemoryReport,
  MemoryUsageEntry,
  MemoryUsageProcess,
} from "@t3tools/contracts/forkMemoryReport";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { FORK_PRODUCT_NAME } from "@t3tools/shared/forkBrand";
import { getTerminalLabel } from "@t3tools/shared/terminalLabelsCopy";
import { useNavigate } from "@tanstack/react-router";
import { T, useGT, Var } from "gt-react";
import { ChevronRightIcon } from "lucide-react";
import { memo, type ReactNode, useState } from "react";

import { useRightPanelSurfaceClose } from "../../hooks/useRightPanelSurfaceClose";
import { formatBytes } from "../../lib/formatBytes";
import { confirmTerminalClose } from "../../lib/terminalCloseConfirm";
import { cn } from "../../lib/utils";
import { selectThreadRightPanelState, useRightPanelStore } from "../../rightPanelStore";
import { useThreadShell } from "../../state/entities";
import { localEnvironmentIdAtom } from "../../state/primaryEnvironment";
import { useEnvironmentQuery } from "../../state/query";
import { serverEnvironment } from "../../state/server";
import { useEnvironmentScope } from "../../state/session";
import { buildThreadRouteParams } from "../../threadRoutes";
import { useForceStopThread } from "../chat/useForceStopThread";
import { useThreadTerminalActions } from "../terminal/useThreadTerminalActions";
import { InlineButton } from "../ui/button";
import { useOwnerWindow } from "~/lib/ownerWindow";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { SidebarMenuButton, SidebarMenuItem } from "../ui/sidebar";
import {
  memoryEntryKey,
  memoryHostSummary,
  memoryTone,
  type MemoryTone,
  threadKeyForPreviewTab,
} from "./memoryIndicator.logic";

const TONE_DOT: Record<MemoryTone, string> = {
  normal: "bg-success",
  warning: "bg-warning",
  critical: "bg-destructive",
  unknown: "bg-muted-foreground/50",
};

const PROVIDER_NAMES: Record<string, string> = { claude: "Claude", codex: "Codex" };
const providerName = (provider: string) => PROVIDER_NAMES[provider] ?? provider;

/** Subscribes only while mounted, so the server samples only while someone can see the figure. */
export const SidebarMemoryIndicator = memo(function SidebarMemoryIndicator() {
  const environmentId = useAtomValue(localEnvironmentIdAtom);
  const canRead = useEnvironmentScope(environmentId, AuthDiagnosticsReadScope);
  const report = useEnvironmentQuery(
    environmentId === null || !canRead
      ? null
      : serverEnvironment.memoryReport({ environmentId, input: {} }),
  ).data;
  if (environmentId === null || report === null) return null;
  const tone = memoryTone(report);
  return (
    <SidebarMenuItem className="shrink-0">
      <Popover>
        <PopoverTrigger render={<SidebarMenuButton size="sm" data-memory-tone={tone} />}>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
            <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", TONE_DOT[tone])} />
            {formatBytes(report.totalBytes)}
          </span>
        </PopoverTrigger>
        <PopoverPopup
          side="top"
          align="start"
          padding="compact"
          className="w-80"
          // Focus stays on the figure, so the first row isn't drawn as focused on open.
          initialFocus={false}
        >
          <MemoryDetails environmentId={environmentId} report={report} tone={tone} />
        </PopoverPopup>
      </Popover>
    </SidebarMenuItem>
  );
});

function MemoryDetails(props: {
  readonly environmentId: EnvironmentId;
  readonly report: MemoryReport;
  readonly tone: MemoryTone;
}) {
  const gt = useGT();
  const summary = memoryHostSummary(props.report);
  const pressure =
    props.tone === "critical"
      ? gt`Critical`
      : props.tone === "warning"
        ? gt`Elevated`
        : props.tone === "normal"
          ? gt`Normal`
          : null;
  return (
    <div className="flex flex-col gap-2 text-xs">
      <PopoverTitle>
        <span className="flex items-baseline justify-between gap-2">
          <span>{FORK_PRODUCT_NAME}</span>
          <span className="tabular-nums">{formatBytes(props.report.totalBytes)}</span>
        </span>
      </PopoverTitle>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-muted-foreground">
        {summary ? (
          <MemoryFact label={gt`RAM`}>
            {gt`${{ percent: Math.round(summary.share * 100) }}% of ${{
              total: formatBytes(summary.totalBytes),
            }}`}
          </MemoryFact>
        ) : null}
        {pressure ? (
          <MemoryFact label={gt`Pressure`}>
            <span className="inline-flex items-center gap-1.5">
              <span aria-hidden className={cn("size-1.5 rounded-full", TONE_DOT[props.tone])} />
              {pressure}
            </span>
          </MemoryFact>
        ) : null}
        {summary ? (
          <MemoryFact label={gt`Swap`}>
            {summary.swapUsedBytes > 0 ? formatBytes(summary.swapUsedBytes) : gt`None`}
          </MemoryFact>
        ) : null}
        <MemoryFact label={gt`Measure`}>
          {props.report.measure === "footprint" ? gt`Footprint` : gt`Resident`}
        </MemoryFact>
      </dl>
      <ul className="-mx-1 flex max-h-80 flex-col overflow-y-auto border-t border-border/60 pt-1">
        {props.report.entries.map((entry) => (
          <MemoryEntryRow
            key={memoryEntryKey(entry)}
            environmentId={props.environmentId}
            entry={entry}
          />
        ))}
      </ul>
    </div>
  );
}

function MemoryFact(props: { readonly label: string; readonly children: ReactNode }) {
  return (
    <>
      <dt>{props.label}</dt>
      <dd className="text-right tabular-nums text-foreground">{props.children}</dd>
    </>
  );
}

function MemoryEntryRow(props: {
  readonly environmentId: EnvironmentId;
  readonly entry: MemoryUsageEntry;
}) {
  const [open, setOpen] = useState(false);
  const { entry } = props;
  return (
    <li className="flex flex-col">
      <div className="flex min-w-0 items-center gap-1.5 rounded-sm px-1 py-0.5 hover:bg-accent/50">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          <ChevronRightIcon
            className={cn("size-3 shrink-0 text-muted-foreground", open && "rotate-90")}
          />
          <MemoryEntryLabel environmentId={props.environmentId} entry={entry} />
        </button>
        <span className="shrink-0 tabular-nums text-muted-foreground">
          {formatBytes(entry.bytes)}
        </span>
        <MemoryEntryAction environmentId={props.environmentId} entry={entry} />
      </div>
      {open ? (
        <ul className="mb-1 ml-5 flex flex-col gap-0.5 text-2xs text-muted-foreground">
          {entry.processes.map((process) => (
            <MemoryProcessRow key={process.pid} process={process} />
          ))}
          {entry.processCount > entry.processes.length ? (
            <li>
              <T>
                and <Var>{entry.processCount - entry.processes.length}</Var> smaller processes
              </T>
            </li>
          ) : null}
        </ul>
      ) : null}
    </li>
  );
}

function MemoryProcessRow(props: { readonly process: MemoryUsageProcess }) {
  const gt = useGT();
  const { process } = props;
  const role =
    process.role === "server"
      ? gt`Server`
      : process.role === "window"
        ? gt`Main window`
        : process.role === "monitor"
          ? gt`Resource monitor`
          : null;
  return (
    <li className="flex min-w-0 items-center gap-2">
      <span className="min-w-0 flex-1 truncate">
        {role ?? process.name}
        <span className="ml-1 opacity-70">{process.pid}</span>
      </span>
      <span className="shrink-0 tabular-nums">{formatBytes(process.bytes)}</span>
    </li>
  );
}

/** The thread a row belongs to: claimed with the process, or found from the tab's right panel. */
function useEntryThread(
  environmentId: EnvironmentId,
  entry: MemoryUsageEntry,
): ScopedThreadRef | null {
  const owner = entry.owner;
  const panelThreadKey = useRightPanelStore((state) =>
    owner.kind === "preview-tab" && owner.threadId === undefined
      ? threadKeyForPreviewTab(state.byThreadKey, owner.tabId)
      : null,
  );
  if (owner.kind === "agent" || owner.kind === "terminal") {
    return scopeThreadRef(environmentId, owner.threadId);
  }
  if (owner.kind === "preview-tab") {
    if (owner.threadId !== undefined) return scopeThreadRef(environmentId, owner.threadId);
    return panelThreadKey === null ? null : parseScopedThreadKey(panelThreadKey);
  }
  return null;
}

function MemoryEntryLabel(props: {
  readonly environmentId: EnvironmentId;
  readonly entry: MemoryUsageEntry;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const owner = props.entry.owner;
  const threadRef = useEntryThread(props.environmentId, props.entry);
  const threadTitle = useThreadShell(threadRef)?.title ?? null;
  const [title, detail] =
    owner.kind === "agent"
      ? [threadTitle ?? gt`Untitled thread`, providerName(owner.provider)]
      : owner.kind === "agent-server"
        ? [gt`${{ provider: providerName(owner.provider) }} (shared)`, gt`Serves several threads`]
        : owner.kind === "terminal"
          ? [getTerminalLabel(owner.terminalId), threadTitle]
          : owner.kind === "preview-tab"
            ? [gt`Browser tab`, threadTitle]
            : owner.kind === "app"
              ? [FORK_PRODUCT_NAME, gt`Server, windows and helpers`]
              : [owner.name, gt`Started by ${{ product: FORK_PRODUCT_NAME }}`];
  return (
    <span className="flex min-w-0 flex-1 flex-col">
      <span className="truncate text-foreground">{title}</span>
      {detail ? (
        threadRef !== null && owner.kind !== "agent" ? (
          <span className="truncate text-2xs text-muted-foreground">
            <InlineButton
              tone="muted"
              onClick={(event) => {
                event.stopPropagation();
                void navigate({
                  to: "/$environmentId/$threadId",
                  params: buildThreadRouteParams(threadRef),
                });
              }}
            >
              {detail}
            </InlineButton>
          </span>
        ) : (
          <span className="truncate text-2xs text-muted-foreground">{detail}</span>
        )
      ) : null}
    </span>
  );
}

function MemoryEntryAction(props: {
  readonly environmentId: EnvironmentId;
  readonly entry: MemoryUsageEntry;
}) {
  const owner = props.entry.owner;
  if (owner.kind === "agent") {
    return <StopAgentAction environmentId={props.environmentId} threadId={owner.threadId} />;
  }
  if (owner.kind === "terminal") {
    return (
      <CloseTerminalAction
        threadRef={scopeThreadRef(props.environmentId, owner.threadId)}
        terminalId={owner.terminalId}
      />
    );
  }
  if (owner.kind === "preview-tab") {
    return <ClosePreviewTabAction environmentId={props.environmentId} entry={props.entry} />;
  }
  return null;
}

/** Ends the agent's process; it starts again with the thread's next message. */
function StopAgentAction(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: Extract<MemoryUsageEntry["owner"], { kind: "agent" }>["threadId"];
}) {
  const forceStop = useForceStopThread(props.environmentId);
  if (!forceStop.canForceStop) return null;
  const stopping = forceStop.stoppingThreadId === props.threadId;
  return (
    <InlineButton
      tone="muted"
      disabled={stopping}
      onClick={() => void forceStop.forceStopThread(props.threadId)}
    >
      {stopping ? <T>Stopping...</T> : <T>Stop</T>}
    </InlineButton>
  );
}

function CloseTerminalAction(props: {
  readonly threadRef: ScopedThreadRef;
  readonly terminalId: string;
}) {
  const terminalActions = useThreadTerminalActions(props.threadRef);
  const view = useOwnerWindow();
  return (
    <InlineButton
      tone="muted"
      onClick={() =>
        void confirmTerminalClose([getTerminalLabel(props.terminalId)], view).then((confirmed) => {
          if (confirmed) terminalActions.closeTerminalSession(props.terminalId);
        })
      }
    >
      <T>Close</T>
    </InlineButton>
  );
}

function ClosePreviewTabAction(props: {
  readonly environmentId: EnvironmentId;
  readonly entry: MemoryUsageEntry;
}) {
  const threadRef = useEntryThread(props.environmentId, props.entry);
  const owner = props.entry.owner;
  const tabId = owner.kind === "preview-tab" ? owner.tabId : null;
  const surface = useRightPanelStore((state) =>
    selectThreadRightPanelState(state.byThreadKey, threadRef).surfaces.find(
      (candidate) => candidate.kind === "preview" && candidate.resourceId === tabId,
    ),
  );
  const { closeSurface } = useRightPanelSurfaceClose({
    threadRef,
    terminalLabelsById: new Map(),
  });
  if (surface === undefined) return null;
  return (
    <InlineButton tone="muted" onClick={() => closeSurface(surface)}>
      <T>Close</T>
    </InlineButton>
  );
}
