// Fork: marks a thread whose checkout has dev servers running in a server hub.
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { part, plural, useGT } from "gt-react";
import { MonitorPlayIcon } from "lucide-react";

import { cn } from "~/lib/utils";
import { useEnvironmentQuerySelector } from "~/state/query";
import { serverEnvironment } from "~/state/server";
import { serverHubEnvironment } from "~/state/serverHub";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import { serverHubBadgeKey } from "../serverHub/serverHub.logic";

/** Subscribes to the hub only while the feature is on, so an unused feature costs nothing. */
export function SidebarThreadServerHubBadge(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string | null;
}) {
  const enabled = useAtomValue(serverEnvironment.configValueAtom(props.environmentId))?.settings
    .serverHubEnabled;
  if (enabled !== true || props.cwd === null) return null;
  return <Badge environmentId={props.environmentId} cwd={props.cwd} />;
}

function Badge(props: { readonly environmentId: EnvironmentId; readonly cwd: string }) {
  const gt = useGT();
  const key = useEnvironmentQuerySelector(
    serverHubEnvironment.state({ environmentId: props.environmentId, input: {} }),
    (result) =>
      serverHubBadgeKey(
        AsyncResult.getOrElse(result, () => null),
        props.cwd,
      ),
  );
  if (key === "") return null;
  const [count, failed, progress] = key.split(":").map(Number) as [number, number, number];
  return (
    <span
      role="img"
      aria-label={gt`${plural(
        { count },
        {
          one: part`${{ count }} dev server running`,
          other: part`${{ count }} dev servers running`,
        },
      )}`}
      className={cn(
        "flex shrink-0 items-center gap-0.5 text-2xs tabular-nums",
        failed > 0
          ? "text-destructive-foreground"
          : progress > 0
            ? "text-warning-foreground"
            : "text-muted-foreground",
      )}
    >
      <MonitorPlayIcon aria-hidden className="size-3" />
      {count}
    </span>
  );
}
