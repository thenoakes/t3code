// Fork: Nexus folder environments. A chip in the thread header, shown when the thread's folder
// changes its agents' environment (such as the Node a version manager picks there) or when reading
// that failed; its popover lists the changes.
import { AuthTerminalOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { FolderEnvironmentState } from "@t3tools/contracts/folderEnvironment";
import { useAtomValue } from "@effect/atom-react";
import { T, useGT, useMessages } from "gt-react";
import { useState } from "react";

import { useNowMinute } from "~/hooks/useNowMinute";
import { cn } from "~/lib/utils";
import { folderEnvironment } from "~/state/folderEnvironment";
import { useEnvironmentQuery } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { RefreshIcon } from "../ui/refresh-icon";

// The server's home isn't known here; user folders read the same on macOS and Linux.
const shortenHome = (path: string) => path.replace(/^\/(?:Users|home)\/[^/]+(?=\/|$)/, "~");

/** PATH counts once however many folders change, as one variable. */
const changeCount = (state: FolderEnvironmentState) =>
  (state.pathAdded.length > 0 || state.pathRemoved.length > 0 ? 1 : 0) + state.variables.length;

export function FolderEnvironmentChip({
  environmentId,
  cwd,
}: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string | null;
}) {
  const gt = useGT();
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const canOperate = useEnvironmentScope(environmentId, AuthTerminalOperateScope);
  const enabled = config?.settings.folderEnvironmentsEnabled === true && canOperate && cwd !== null;
  const query = useEnvironmentQuery(
    enabled ? folderEnvironment.state({ environmentId, input: { cwd } }) : null,
  );
  const state = query.data;
  if (!enabled || state === null) return null;
  const failed = state.status === "failed" || state.status === "timedOut";
  const count = changeCount(state);
  if (!failed && (state.status !== "ready" || count === 0)) return null;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Badge
            render={<button type="button" />}
            variant={failed ? "warning" : "outline"}
            size="sm"
            className="shrink-0 font-mono tabular-nums"
          />
        }
      >
        {failed ? gt`env !` : gt`env ${{ count }}`}
      </PopoverTrigger>
      <PopoverPopup align="end" padding="compact" className="w-96 max-w-[calc(100vw-2rem)]">
        <FolderEnvironmentDetails
          environmentId={environmentId}
          cwd={cwd}
          state={state}
          onRefreshed={query.refresh}
        />
      </PopoverPopup>
    </Popover>
  );
}

function FolderEnvironmentDetails({
  environmentId,
  cwd,
  state,
  onRefreshed,
}: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly state: FolderEnvironmentState;
  readonly onRefreshed: () => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const refresh = useAtomCommand(folderEnvironment.refresh, { reportFailure: true });
  const [refreshing, setRefreshing] = useState(false);
  const nowMs = Date.parse(useNowMinute());
  const capturedAt =
    state.capturedAt === undefined
      ? null
      : formatRelativeTimeLabel(new Date(state.capturedAt).toISOString(), messages, nowMs);
  const statusLabel =
    state.status === "failed"
      ? gt`Failed`
      : state.status === "timedOut"
        ? gt`Timed out`
        : gt`Ready`;
  return (
    <div className="flex flex-col gap-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <PopoverTitle>
          <T>Folder environment</T>
        </PopoverTitle>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={gt`Read again`}
          disabled={refreshing}
          onClick={async () => {
            setRefreshing(true);
            await refresh({ environmentId, input: { cwd } });
            setRefreshing(false);
            onRefreshed();
          }}
        >
          <RefreshIcon refreshing={refreshing} />
        </Button>
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
        <dt className="text-muted-foreground">
          <T>Status</T>
        </dt>
        <dd className={cn(state.status !== "ready" && "text-warning-foreground")}>
          {capturedAt ? `${statusLabel} · ${capturedAt}` : statusLabel}
        </dd>
        {state.message ? (
          <>
            <dt className="text-muted-foreground">
              <T>Error</T>
            </dt>
            <dd className="break-words">{state.message}</dd>
          </>
        ) : null}
        <PathRows label={gt`PATH +`} entries={state.pathAdded} />
        <PathRows label={gt`PATH −`} entries={state.pathRemoved} />
        {state.variables.length > 0 ? (
          <>
            <dt className="text-muted-foreground">
              <T>Set</T>
            </dt>
            <dd className="break-all font-mono">{state.variables.join(" ")}</dd>
          </>
        ) : null}
      </dl>
    </div>
  );
}

function PathRows({
  label,
  entries,
}: {
  readonly label: string;
  readonly entries: ReadonlyArray<string>;
}) {
  if (entries.length === 0) return null;
  return (
    <>
      <dt className="font-mono text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 flex-col font-mono">
        {entries.map((entry) => (
          <span key={entry} className="break-all">
            {shortenHome(entry)}
          </span>
        ))}
      </dd>
    </>
  );
}
