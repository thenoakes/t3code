// Fork: the Dev clients tab. It lists the dev servers a server hub runs, starts and stops them,
// and opens them; the hub owns ports, sign-in and what runs.
import { useAtomValue } from "@effect/atom-react";
import { AuthSettingsWriteScope, AuthTerminalOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type {
  ServerHubDefinition,
  ServerHubIdentity,
  ServerHubState,
} from "@t3tools/contracts/serverHub";
import { T, useGT } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  CopyPlusIcon,
  EllipsisIcon,
  ExternalLinkIcon,
  FolderGit2Icon,
  KeyRoundIcon,
  PaletteIcon,
  PlayIcon,
  PlusIcon,
  RotateCwIcon,
  ScrollTextIcon,
  ServerIcon,
  SquareIcon,
  TriangleAlertIcon,
  UserRoundCogIcon,
} from "lucide-react";
import { useState } from "react";

import { toastManager } from "../ui/toast";

import { useOpenLink } from "~/browser/useOpenLink";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { isElectron } from "~/env";
import { cn } from "~/lib/utils";
import { localEnvironmentIdAtom } from "~/state/primaryEnvironment";
import { useEnvironmentQuery } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { serverEnvironment } from "~/state/server";
import { serverHubEnvironment } from "~/state/serverHub";
import { useAtomCommand } from "~/state/use-atom-command";

import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { ServerHubIdentityDialog } from "./ServerHubIdentityDialog";
import { ServerMark, TONE_FILL, type ServerTone } from "./ServerHubMark";
import { ServerHubMarkDialog } from "./ServerHubMarkDialog";
import { ServerHubStartDialog } from "./ServerHubStartDialog";
import {
  displayAddress,
  hiddenRowCount,
  serverHubRows,
  resolveServerMark,
  startableDefinitions,
  worktreeName,
  type ResolvedServerMark,
  type ServerHubRow,
} from "./serverHub.logic";

const LOG_LINES = 200;

const ANSI_ESCAPES = /\u001b\[[0-9;]*[A-Za-z]/g;
const stripAnsi = (text: string) => text.replace(ANSI_ESCAPES, "");

const toneOf = (row: ServerHubRow): ServerTone =>
  row.failed
    ? "failed"
    : row.inProgress
      ? "busy"
      : row.server.status === "ready"
        ? "ready"
        : "idle";

const TONE_PILL: Record<ServerTone, string> = {
  ready: "bg-success/12 text-success-foreground",
  busy: "bg-warning/14 text-warning-foreground",
  failed: "bg-destructive/12 text-destructive-foreground",
  idle: "bg-foreground/7 text-muted-foreground",
};

/** `*.localhost` hub URLs resolve only on the machine the hub runs on. */
function useHubUrlsReachable(environmentId: EnvironmentId) {
  const localEnvironmentId = useAtomValue(localEnvironmentIdAtom);
  const hostname = typeof window === "undefined" ? "" : window.location.hostname;
  const loopback =
    ["localhost", "127.0.0.1", "[::1]"].includes(hostname) || hostname.endsWith(".localhost");
  return localEnvironmentId === environmentId && (isElectron || loopback);
}

export function ServerHubPanel(props: {
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
  readonly cwd: string;
}) {
  const { environmentId, threadRef, cwd } = props;
  const state = useEnvironmentQuery(serverHubEnvironment.state({ environmentId, input: {} })).data;
  if (state === null) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner size="md" tone="muted" />
      </div>
    );
  }
  if (!state.enabled) return <HubOff />;
  if (!state.reachable) return <HubNotRunning environmentId={environmentId} state={state} />;
  return <HubContent environmentId={environmentId} threadRef={threadRef} cwd={cwd} state={state} />;
}

function HubOff() {
  return (
    <Empty size="compact">
      <EmptyHeader>
        <EmptyTitle>
          <T>Server hub is off</T>
        </EmptyTitle>
        <EmptyDescription>
          <T>Turn it on in Settings → Nexus tools.</T>
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

function HubNotRunning(props: {
  readonly environmentId: EnvironmentId;
  readonly state: ServerHubState;
}) {
  const refresh = useAtomCommand(serverHubEnvironment.refresh, { reportFailure: false });
  return (
    <Empty size="compact">
      <EmptyHeader>
        <EmptyTitle>
          <T>Server hub not running</T>
        </EmptyTitle>
        <EmptyDescription>
          <span className="block font-mono text-xs">{props.state.url}</span>
          {props.state.error === null ? null : (
            <span className="block text-xs">{props.state.error}</span>
          )}
        </EmptyDescription>
      </EmptyHeader>
      <Button
        size="sm"
        variant="outline"
        onClick={() => void refresh({ environmentId: props.environmentId, input: {} })}
      >
        <T>Retry</T>
      </Button>
    </Empty>
  );
}

function HubContent(props: {
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
  readonly cwd: string;
  readonly state: ServerHubState;
}) {
  const { environmentId, threadRef, cwd, state } = props;
  const gt = useGT();
  const status = state.status!;
  const [showAll, setShowAll] = useState(false);
  const [logsFor, setLogsFor] = useState<string | null>(null);
  const [options, setOptions] = useState(false);
  const [identityUrl, setIdentityUrl] = useState<string | null>(null);
  const [launching, setLaunching] = useState<ReadonlySet<string>>(new Set());
  const settings = useAtomValue(serverEnvironment.configValueAtom(environmentId))?.settings;
  const messageType = settings?.serverHubIdentityMessageType;
  const marks = settings?.serverHubMarks ?? [];
  const markOf = (key: string, name: string) => resolveServerMark(marks, key, name);
  const [customising, setCustomising] = useState<{ key: string; name: string } | null>(null);
  const canCustomise = useEnvironmentScope(environmentId, AuthSettingsWriteScope);
  const updateSettings = useAtomCommand(serverEnvironment.updateSettings);
  const canOperate = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const reachableHere = useHubUrlsReachable(environmentId);
  const openLink = useOpenLink(threadRef);
  const start = useAtomCommand(serverHubEnvironment.start);
  const stop = useAtomCommand(serverHubEnvironment.stop);
  const definitions = useEnvironmentQuery(
    serverHubEnvironment.definitions({ environmentId, input: { worktree: cwd } }),
  ).data;

  const rows = serverHubRows(status, cwd, showAll);
  const hidden = hiddenRowCount(status, cwd);
  const here = status.running.length - hidden;
  const startable = showAll ? [] : startableDefinitions(definitions ?? [], rows);
  // The hub takes up to two minutes, so the row shows from its own events, not from this call.
  const startServer = (definition: ServerHubDefinition) => {
    setLaunching((keys) => new Set(keys).add(definition.key));
    void start({ environmentId, input: { name: definition.key, worktree: cwd } }).finally(() =>
      setLaunching((keys) => {
        const next = new Set(keys);
        next.delete(definition.key);
        return next;
      }),
    );
  };
  const restart = (row: ServerHubRow) =>
    void start({
      environmentId,
      input: { name: row.server.definition, worktree: row.server.worktree, id: row.server.id },
    });
  const startCopy = (row: ServerHubRow) =>
    void start({
      environmentId,
      input: { name: row.server.definition, worktree: row.server.worktree, another: true },
    });

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className="flex h-10 min-h-10 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-2"
        data-surface-subheader
      >
        <ToggleGroup
          aria-label={gt`Servers shown`}
          value={[showAll ? "all" : "checkout"]}
          onValueChange={(next) => {
            if (next[0] === "checkout" || next[0] === "all") setShowAll(next[0] === "all");
          }}
        >
          <Toggle value="checkout">
            <T>This checkout</T>
            <ToggleCount count={here} />
          </Toggle>
          <Toggle value="all">
            <T>All</T>
            <ToggleCount count={status.running.length} />
          </Toggle>
        </ToggleGroup>
        <Menu>
          <MenuTrigger render={<Button size="sm" variant="outline" disabled={!canOperate} />}>
            <PlayIcon className="size-3.5" /> <T>Start</T>
            <ChevronDownIcon className="size-3.5" />
          </MenuTrigger>
          <MenuPopup align="end">
            {(definitions ?? []).map((definition) => (
              <MenuItem key={definition.key} onClick={() => startServer(definition)}>
                <ServerMark mark={markOf(definition.key, definition.name)} size="xs" />
                {definition.name}
              </MenuItem>
            ))}
            {definitions !== null && definitions.length === 0 ? (
              <MenuItem disabled>
                <T>Nothing can start here</T>
              </MenuItem>
            ) : null}
            <MenuSeparator />
            <MenuItem
              disabled={definitions === null || definitions.length === 0}
              onClick={() => setOptions(true)}
            >
              <T>Start with options…</T>
            </MenuItem>
          </MenuPopup>
        </Menu>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-2">
        {status.identity ? (
          <DefaultIdentity
            identity={status.identity}
            canChange={reachableHere}
            onChange={() => setIdentityUrl(status.identity!.chooseUrl)}
          />
        ) : null}
        {rows.length === 0 ? (
          <NothingRunning hidden={showAll ? 0 : hidden} onShowAll={() => setShowAll(true)} />
        ) : (
          <ul className="flex flex-col gap-2">
            {rows.map((row) => (
              <ServerCard
                key={row.server.id}
                row={row}
                mark={markOf(row.server.definition, row.name)}
                showWorktree={showAll}
                environmentId={environmentId}
                canOperate={canOperate}
                reachableHere={reachableHere}
                logsOpen={logsFor === row.server.id}
                onOpen={(event) => void openLink(row.server.url, event ? { event } : undefined)}
                onChangeUser={() => setIdentityUrl(row.server.identity?.chooseUrl ?? null)}
                onLogs={() => setLogsFor(logsFor === row.server.id ? null : row.server.id)}
                onRestart={() => restart(row)}
                onStartCopy={() => startCopy(row)}
                onStop={() => void stop({ environmentId, input: { id: row.server.id } })}
                onCustomise={
                  canCustomise
                    ? () => setCustomising({ key: row.server.definition, name: row.name })
                    : null
                }
              />
            ))}
          </ul>
        )}
        {startable.length > 0 ? (
          <QuickStart
            definitions={startable}
            markOf={markOf}
            anyRunning={rows.length > 0}
            launching={launching}
            disabled={!canOperate}
            onStart={startServer}
          />
        ) : null}
        {(status.definitionErrors?.length ?? 0) > 0 ? (
          <p className="flex items-center gap-1.5 px-1 text-xs text-warning-foreground">
            <TriangleAlertIcon className="size-3.5 shrink-0" />
            {gt`${{ count: status.definitionErrors?.length ?? 0 }} definition files failed to load.`}
          </p>
        ) : null}
      </div>
      {identityUrl !== null && messageType !== undefined ? (
        <ServerHubIdentityDialog
          chooseUrl={identityUrl}
          messageType={messageType}
          onOpenExternally={() => void openLink(identityUrl)}
          onClose={(changed) => {
            setIdentityUrl(null);
            if (changed) {
              toastManager.add({
                type: "info",
                title: gt`Reload the server's tabs to sign in as the new user.`,
              });
            }
          }}
        />
      ) : null}
      {customising ? (
        <ServerHubMarkDialog
          definitionKey={customising.key}
          name={customising.name}
          marks={marks}
          onClose={() => setCustomising(null)}
          onSave={(next) => {
            setCustomising(null);
            void updateSettings({ environmentId, input: { patch: { serverHubMarks: next } } });
          }}
        />
      ) : null}
      {options && definitions ? (
        <ServerHubStartDialog
          definitions={definitions}
          onClose={() => setOptions(false)}
          onStart={(definition, extra) => {
            setOptions(false);
            void start({
              environmentId,
              input: { name: definition.key, worktree: cwd, ...extra },
            });
          }}
        />
      ) : null}
    </div>
  );
}

function ToggleCount(props: { readonly count: number }) {
  if (props.count === 0) return null;
  return (
    <span className="ml-1 rounded-full bg-foreground/8 px-1.5 text-2xs leading-4 font-medium tabular-nums">
      {props.count}
    </span>
  );
}

function NothingRunning(props: { readonly hidden: number; readonly onShowAll: () => void }) {
  const gt = useGT();
  return (
    <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-border px-4 py-6 text-center">
      <span className="grid size-9 place-items-center rounded-full bg-foreground/5 text-muted-foreground">
        <ServerIcon className="size-4" />
      </span>
      <p className="text-sm font-medium">
        <T>Nothing running here</T>
      </p>
      {props.hidden > 0 ? (
        <button
          type="button"
          className="text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          onClick={props.onShowAll}
        >
          {gt`${{ count: props.hidden }} running in other checkouts`}
        </button>
      ) : null}
    </div>
  );
}

function DefaultIdentity(props: {
  readonly identity: ServerHubIdentity;
  readonly canChange: boolean;
  readonly onChange: () => void;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2 px-1 text-xs">
      <span className="shrink-0 text-muted-foreground">
        <T>Signs in as</T>
      </span>
      <IdentityPill
        identity={props.identity}
        disabled={!props.canChange}
        onClick={props.onChange}
      />
    </div>
  );
}

function IdentityPill(props: {
  readonly identity: ServerHubIdentity;
  readonly disabled: boolean;
  readonly onClick: () => void;
}) {
  const gt = useGT();
  const { identity } = props;
  const healthy = identity.state === "ok";
  return (
    <span className="group/subject flex min-w-0 items-center gap-0.5">
      <SharedTooltipTrigger
        render={
          <button
            type="button"
            disabled={props.disabled}
            onClick={props.onClick}
            className={cn(
              "inline-flex min-w-0 items-center gap-1 rounded-full border px-2 py-px text-2xs leading-4 font-medium transition-colors disabled:cursor-default",
              healthy
                ? "border-border bg-foreground/5 text-muted-foreground not-disabled:hover:border-foreground/25 not-disabled:hover:text-foreground"
                : "border-warning/40 bg-warning/10 text-warning-foreground not-disabled:hover:border-warning/70",
            )}
          />
        }
        label={props.disabled ? gt`Opens only on the hub's machine` : gt`Change user`}
      >
        {healthy ? (
          <KeyRoundIcon className="size-3 shrink-0" />
        ) : (
          <TriangleAlertIcon className="size-3 shrink-0" />
        )}
        <span className="min-w-0 truncate">
          {identity.label}
          {identity.detail ? <span className="opacity-70"> · {identity.detail}</span> : null}
          {healthy ? null : <span> · {identity.state}</span>}
        </span>
        {identity.own ? <span className="shrink-0 opacity-70">{gt`own`}</span> : null}
      </SharedTooltipTrigger>
      {identity.subject ? (
        <HoverCopyButton
          group="subject"
          value={identity.subject}
          label={gt`Copy ${{ subject: identity.subject }}`}
          failure={gt`Could not copy the user's resource name.`}
        />
      ) : null}
    </span>
  );
}

/** Shown while its `group/<name>` ancestor is hovered or it has focus. */
function HoverCopyButton(props: {
  readonly group: "address" | "subject";
  readonly value: string;
  readonly label: string;
  readonly failure: string;
}) {
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard({
    onError: () => toastManager.add({ type: "error", title: props.failure }),
  });
  const label = isCopied ? gt`Copied` : props.label;
  return (
    <span
      className={cn(
        "-my-0.5 shrink-0 opacity-0 has-[:focus-visible]:opacity-100",
        props.group === "address"
          ? "group-hover/address:opacity-100"
          : "group-hover/subject:opacity-100",
        isCopied && "opacity-100",
      )}
    >
      <SharedTooltipTrigger
        render={
          <Button
            type="button"
            size="icon-micro"
            variant="ghost-muted"
            aria-label={label}
            onClick={() => copyToClipboard(props.value, undefined)}
          />
        }
        label={label}
      >
        {isCopied ? <CheckIcon /> : <CopyIcon />}
      </SharedTooltipTrigger>
    </span>
  );
}

function StatePill(props: { readonly row: ServerHubRow; readonly tone: ServerTone }) {
  const gt = useGT();
  const { status } = props.row.server;
  const label =
    status === "installing"
      ? gt`Installing`
      : status === "starting"
        ? gt`Starting`
        : status === "ready"
          ? gt`Running`
          : status === "failed"
            ? gt`Failed`
            : status === "stopped"
              ? gt`Stopped`
              : status;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 text-3xs leading-4 font-semibold tracking-wider uppercase",
        TONE_PILL[props.tone],
      )}
    >
      {props.row.inProgress ? <Spinner size="xs" /> : null}
      {label}
    </span>
  );
}

function RowAction(props: {
  readonly label: string;
  readonly disabled?: boolean;
  readonly pressed?: boolean;
  readonly destructive?: boolean;
  readonly onClick: () => void;
  readonly children: React.ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          size="icon-xs"
          variant={props.destructive ? "ghost-destructive" : "ghost-muted"}
          aria-label={props.label}
          aria-pressed={props.pressed}
          data-pressed={props.pressed ? "" : undefined}
          disabled={props.disabled}
          onClick={props.onClick}
        />
      }
      label={props.label}
    >
      {props.children}
    </SharedTooltipTrigger>
  );
}

function ServerCard(props: {
  readonly row: ServerHubRow;
  readonly mark: ResolvedServerMark;
  readonly showWorktree: boolean;
  readonly environmentId: EnvironmentId;
  readonly canOperate: boolean;
  readonly reachableHere: boolean;
  readonly logsOpen: boolean;
  readonly onOpen: (event?: React.MouseEvent) => void;
  readonly onChangeUser: () => void;
  readonly onLogs: () => void;
  readonly onRestart: () => void;
  readonly onStartCopy: () => void;
  readonly onStop: () => void;
  readonly onCustomise: (() => void) | null;
}) {
  const gt = useGT();
  const { row } = props;
  const { server } = row;
  const tone = toneOf(row);
  const address = displayAddress(server.url);
  const openable = props.reachableHere && server.status === "ready";
  const stopped = tone === "idle" || tone === "failed";
  const { copyToClipboard } = useCopyToClipboard({
    onError: () => toastManager.add({ type: "error", title: gt`Could not copy the address.` }),
  });
  return (
    <li
      className={cn(
        "relative min-w-0 rounded-xl border bg-foreground/[0.025] py-2.5 pr-2 pl-3 shadow-xs/5 transition-[border-color,box-shadow]",
        props.logsOpen
          ? "border-primary/45 ring-1 ring-primary/20"
          : "border-border hover:border-foreground/20 hover:shadow-sm/5",
      )}
    >
      <span
        aria-hidden
        className={cn("absolute top-3 bottom-3 -left-px w-[3px] rounded-r-full", TONE_FILL[tone])}
      />
      <div className="flex min-w-0 items-center gap-2.5">
        <ServerMark mark={props.mark} tone={tone} />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="truncate text-sm leading-5 font-semibold">{row.name}</span>
            {row.copy ? (
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                {row.copy}
              </span>
            ) : null}
            <StatePill row={row} tone={tone} />
          </div>
          <span className="group/address flex min-w-0 items-center gap-0.5">
            {openable ? (
              <a
                href={server.url}
                className="truncate font-mono text-xs font-medium text-primary hover:underline"
                onClick={(event) => {
                  event.preventDefault();
                  props.onOpen(event);
                }}
                onAuxClick={(event) => {
                  if (event.button !== 1) return;
                  event.preventDefault();
                  props.onOpen(event);
                }}
              >
                {address}
              </a>
            ) : (
              <span className="truncate font-mono text-xs text-muted-foreground">{address}</span>
            )}
            <HoverCopyButton
              group="address"
              value={server.url}
              label={gt`Copy address`}
              failure={gt`Could not copy the address.`}
            />
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-0.5 self-start">
          <RowAction
            label={props.reachableHere ? gt`Open` : gt`Opens only on the hub's machine`}
            disabled={!openable}
            onClick={() => props.onOpen()}
          >
            <ExternalLinkIcon />
          </RowAction>
          <RowAction label={gt`Logs`} pressed={props.logsOpen} onClick={props.onLogs}>
            <ScrollTextIcon />
          </RowAction>
          {stopped ? (
            <RowAction label={gt`Start`} disabled={!props.canOperate} onClick={props.onRestart}>
              <PlayIcon />
            </RowAction>
          ) : (
            <RowAction
              label={gt`Stop`}
              destructive
              disabled={!props.canOperate}
              onClick={props.onStop}
            >
              <SquareIcon />
            </RowAction>
          )}
          <Menu>
            <MenuTrigger
              render={
                <Button type="button" size="icon-xs" variant="ghost-muted" aria-label={gt`More`} />
              }
            >
              <EllipsisIcon />
            </MenuTrigger>
            <MenuPopup align="end">
              <MenuItem disabled={!props.canOperate} onClick={props.onRestart}>
                <RotateCwIcon /> <T>Restart</T>
              </MenuItem>
              <MenuItem disabled={!props.canOperate} onClick={props.onStartCopy}>
                <CopyPlusIcon /> <T>Start another copy</T>
              </MenuItem>
              {server.identity ? (
                <MenuItem disabled={!props.reachableHere} onClick={props.onChangeUser}>
                  <UserRoundCogIcon /> <T>Change user</T>
                </MenuItem>
              ) : null}
              {props.onCustomise ? (
                <MenuItem onClick={props.onCustomise}>
                  <PaletteIcon /> <T>Customise…</T>
                </MenuItem>
              ) : null}
              <MenuSeparator />
              <MenuItem onClick={() => copyToClipboard(server.url, undefined)}>
                <CopyIcon /> <T>Copy address</T>
              </MenuItem>
              {stopped ? null : (
                <MenuItem disabled={!props.canOperate} onClick={props.onStop}>
                  <SquareIcon /> <T>Stop</T>
                </MenuItem>
              )}
            </MenuPopup>
          </Menu>
        </div>
      </div>
      {props.showWorktree || server.identity ? (
        <div className="mt-2 flex min-w-0 flex-wrap items-center gap-1.5 pl-10.5">
          {props.showWorktree ? (
            <span className="inline-flex min-w-0 items-center gap-1 rounded-full bg-foreground/5 px-2 py-px text-2xs leading-4 text-muted-foreground">
              <FolderGit2Icon className="size-3 shrink-0" />
              <span className="truncate">{worktreeName(server.worktree)}</span>
            </span>
          ) : null}
          {server.identity ? (
            <IdentityPill
              identity={server.identity}
              disabled={!props.reachableHere}
              onClick={props.onChangeUser}
            />
          ) : null}
        </div>
      ) : null}
      {row.failed && server.error ? (
        <p className="mt-2 ml-10.5 rounded-md bg-destructive/8 px-2 py-1.5 text-xs break-words text-destructive-foreground">
          {server.error}
        </p>
      ) : null}
      {props.logsOpen ? <HubLogs environmentId={props.environmentId} id={server.id} /> : null}
    </li>
  );
}

/** One-click starts for what this checkout can run but isn't running yet. */
function QuickStart(props: {
  readonly definitions: ReadonlyArray<ServerHubDefinition>;
  readonly markOf: (key: string, name: string) => ResolvedServerMark;
  readonly anyRunning: boolean;
  readonly launching: ReadonlySet<string>;
  readonly disabled: boolean;
  readonly onStart: (definition: ServerHubDefinition) => void;
}) {
  const gt = useGT();
  return (
    <section className="flex flex-col gap-1.5">
      <h3 className="px-1 text-3xs font-semibold tracking-wider text-muted-foreground uppercase">
        {props.anyRunning ? <T>Start another</T> : <T>Start a dev server</T>}
      </h3>
      <div className="flex flex-wrap gap-1.5">
        {props.definitions.map((definition) => {
          const launching = props.launching.has(definition.key);
          return (
            <button
              key={definition.key}
              type="button"
              disabled={props.disabled || launching}
              aria-label={gt`Start ${{ name: definition.name }}`}
              onClick={() => props.onStart(definition)}
              className="group/start inline-flex max-w-full min-w-0 items-center gap-1.5 rounded-lg border border-dashed border-border py-1 pr-2 pl-1 text-xs transition-colors not-disabled:hover:border-solid not-disabled:hover:border-primary/45 not-disabled:hover:bg-primary/6 disabled:opacity-60"
            >
              <ServerMark mark={props.markOf(definition.key, definition.name)} size="sm" />
              <span className="truncate">{definition.name}</span>
              {launching ? (
                <Spinner size="xs" />
              ) : (
                <PlusIcon className="size-3 shrink-0 text-muted-foreground group-hover/start:text-primary" />
              )}
            </button>
          );
        })}
      </div>
    </section>
  );
}

function HubLogs(props: { readonly environmentId: EnvironmentId; readonly id: string }) {
  const logs = useEnvironmentQuery(
    serverHubEnvironment.logs({
      environmentId: props.environmentId,
      input: { id: props.id, lines: LOG_LINES },
    }),
  );
  return (
    <pre className="mt-2.5 max-h-64 overflow-auto rounded-lg border border-border/60 bg-foreground/[0.04] p-2 font-mono text-2xs leading-4 whitespace-pre-wrap break-all text-muted-foreground">
      {logs.data === null ? (logs.error ?? "") : stripAnsi(logs.data.logs.join("\n"))}
    </pre>
  );
}
