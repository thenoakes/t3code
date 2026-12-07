// Fork: the Dev clients tab. It lists the dev servers a server hub runs, starts and stops them,
// and opens them; the hub owns ports, sign-in and what runs.
import { useAtomValue } from "@effect/atom-react";
import {
  AuthTerminalOperateScope,
  type EnvironmentId,
  type ScopedThreadRef,
  type ServerHubDefinition,
  type ServerHubIdentity,
  type ServerHubState,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  CopyIcon,
  CopyPlusIcon,
  PlayIcon,
  RotateCwIcon,
  ScrollTextIcon,
  SquareIcon,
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

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { Menu, MenuItem, MenuPopup, MenuSeparator, MenuTrigger } from "../ui/menu";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { ServerHubIdentityDialog } from "./ServerHubIdentityDialog";
import { ServerHubStartDialog } from "./ServerHubStartDialog";
import { hiddenRowCount, serverHubRows, worktreeName, type ServerHubRow } from "./serverHub.logic";

const LOG_LINES = 200;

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
          <T>Turn it on in Settings → Optional features.</T>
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
  const messageType = useAtomValue(serverEnvironment.configValueAtom(environmentId))?.settings
    .serverHubIdentityMessageType;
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
  // The hub takes up to two minutes, so the row shows from its own events, not from this call.
  const startServer = (definition: ServerHubDefinition) =>
    void start({ environmentId, input: { name: definition.key, worktree: cwd } });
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
          </Toggle>
          <Toggle value="all">
            <T>All</T>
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
      <div className="min-h-0 flex-1 overflow-y-auto">
        {status.identity ? (
          <DefaultIdentity
            identity={status.identity}
            canChange={reachableHere}
            onChange={() => setIdentityUrl(status.identity!.chooseUrl)}
          />
        ) : null}
        {rows.length === 0 ? (
          <p className="px-3 py-6 text-center text-xs text-muted-foreground">
            {hidden > 0 && !showAll
              ? gt`Nothing running in this checkout. ${{ count: hidden }} running elsewhere.`
              : gt`Nothing running.`}
          </p>
        ) : (
          <ul className="divide-y divide-border/60">
            {rows.map((row) => (
              <HubRowItem
                key={row.server.id}
                row={row}
                showWorktree={showAll}
                environmentId={environmentId}
                canOperate={canOperate}
                reachableHere={reachableHere}
                logsOpen={logsFor === row.server.id}
                onOpen={(event) => void openLink(row.server.url, { event })}
                onChangeUser={() => setIdentityUrl(row.server.identity?.chooseUrl ?? null)}
                onLogs={() => setLogsFor(logsFor === row.server.id ? null : row.server.id)}
                onRestart={() => restart(row)}
                onStartCopy={() => startCopy(row)}
                onStop={() => void stop({ environmentId, input: { id: row.server.id } })}
              />
            ))}
          </ul>
        )}
        {(status.definitionErrors?.length ?? 0) > 0 ? (
          <p className="px-3 py-2 text-xs text-warning-foreground">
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

function DefaultIdentity(props: {
  readonly identity: ServerHubIdentity;
  readonly canChange: boolean;
  readonly onChange: () => void;
}) {
  return (
    <div className="flex items-center gap-2 border-b border-border/60 px-3 py-1.5 text-xs">
      <span className="text-muted-foreground">
        <T>Signs in as</T>
      </span>
      <IdentityText identity={props.identity} />
      <Button
        className="ml-auto"
        size="xs"
        variant="ghost"
        disabled={!props.canChange}
        onClick={props.onChange}
      >
        <T>Change</T>
      </Button>
    </div>
  );
}

function IdentityText(props: { readonly identity: ServerHubIdentity }) {
  const gt = useGT();
  const { identity } = props;
  return (
    <span className="group/subject flex min-w-0 items-center gap-0.5">
      <span className="min-w-0 truncate">
        <span className={cn(identity.state !== "ok" && "text-warning-foreground")}>
          {identity.label}
        </span>
        {identity.detail ? (
          <span className="text-muted-foreground"> · {identity.detail}</span>
        ) : null}
        {identity.state !== "ok" ? (
          <span className="text-warning-foreground"> · {identity.state}</span>
        ) : null}
      </span>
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
            variant="ghost"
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

function StatusBadge(props: { readonly row: ServerHubRow }) {
  const gt = useGT();
  const { row } = props;
  const label =
    row.server.status === "installing"
      ? gt`Installing`
      : row.server.status === "starting"
        ? gt`Starting`
        : row.server.status === "ready"
          ? gt`Ready`
          : row.server.status === "failed"
            ? gt`Failed`
            : row.server.status === "stopped"
              ? gt`Stopped`
              : row.server.status;
  return (
    <Badge
      size="sm"
      variant={
        row.failed
          ? "error"
          : row.inProgress
            ? "info"
            : row.server.status === "ready"
              ? "success"
              : "outline"
      }
    >
      {row.inProgress ? <Spinner size="xs" /> : null}
      {label}
    </Badge>
  );
}

function RowAction(props: {
  readonly label: string;
  readonly disabled?: boolean;
  readonly onClick: () => void;
  readonly children: React.ReactNode;
}) {
  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          aria-label={props.label}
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

function HubRowItem(props: {
  readonly row: ServerHubRow;
  readonly showWorktree: boolean;
  readonly environmentId: EnvironmentId;
  readonly canOperate: boolean;
  readonly reachableHere: boolean;
  readonly logsOpen: boolean;
  readonly onOpen: (event: React.MouseEvent) => void;
  readonly onChangeUser: () => void;
  readonly onLogs: () => void;
  readonly onRestart: () => void;
  readonly onStartCopy: () => void;
  readonly onStop: () => void;
}) {
  const gt = useGT();
  const { row } = props;
  const { server } = row;
  const address = server.url.replace(/^https?:\/\//, "");
  const openable = props.reachableHere && server.status === "ready";
  return (
    <li className="px-3 py-2">
      <div className="flex items-center gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="truncate text-sm font-medium">{row.name}</span>
          {row.copy ? <span className="text-xs text-muted-foreground">{row.copy}</span> : null}
          <StatusBadge row={row} />
        </div>
        <div className="flex shrink-0 items-center">
          {server.identity ? (
            <RowAction
              label={gt`Change user`}
              disabled={!props.reachableHere}
              onClick={props.onChangeUser}
            >
              <UserRoundCogIcon className="size-3.5" />
            </RowAction>
          ) : null}
          <RowAction label={gt`Logs`} onClick={props.onLogs}>
            <ScrollTextIcon className={cn("size-3.5", props.logsOpen && "text-foreground")} />
          </RowAction>
          <RowAction label={gt`Restart`} disabled={!props.canOperate} onClick={props.onRestart}>
            <RotateCwIcon className="size-3.5" />
          </RowAction>
          <RowAction
            label={gt`Start another copy`}
            disabled={!props.canOperate}
            onClick={props.onStartCopy}
          >
            <CopyPlusIcon className="size-3.5" />
          </RowAction>
          <RowAction label={gt`Stop`} disabled={!props.canOperate} onClick={props.onStop}>
            <SquareIcon className="size-3.5" />
          </RowAction>
        </div>
      </div>
      <div className="mt-0.5 flex min-w-0 items-baseline gap-2 text-xs text-muted-foreground">
        {props.showWorktree ? (
          <span className="shrink-0">{worktreeName(server.worktree)}</span>
        ) : null}
        <span className="group/address flex min-w-0 items-center gap-0.5">
          {openable ? (
            <a
              href={server.url}
              className="truncate font-mono hover:text-foreground hover:underline"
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
          ) : props.reachableHere ? (
            <span className="truncate font-mono">{address}</span>
          ) : (
            <SharedTooltipTrigger
              render={<span className="truncate font-mono" />}
              label={gt`Opens only on the hub's machine`}
            >
              {address}
            </SharedTooltipTrigger>
          )}
          <HoverCopyButton
            group="address"
            value={server.url}
            label={gt`Copy address`}
            failure={gt`Could not copy the address.`}
          />
        </span>
        {server.identity ? <IdentityText identity={server.identity} /> : null}
        {server.identity?.own ? <span className="shrink-0">{gt`own`}</span> : null}
      </div>
      {row.failed && server.error ? (
        <p className="mt-1 text-xs text-destructive-foreground">{server.error}</p>
      ) : null}
      {props.logsOpen ? <HubLogs environmentId={props.environmentId} id={server.id} /> : null}
    </li>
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
    <pre className="mt-2 max-h-64 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-2xs leading-4 whitespace-pre-wrap break-all">
      {logs.data === null ? (logs.error ?? "") : logs.data.logs.join("\n")}
    </pre>
  );
}
