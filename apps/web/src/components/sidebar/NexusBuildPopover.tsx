/* oxlint-disable t3code/no-untranslated-copy -- Fork: Nexus-only maintainer UI, English only. */
// Fork: the Nexus wordmark opens this build's details: when it was built, how far it is behind
// the checkout's nexus branch and origin/nexus, and an Update button that pulls, rebuilds and
// reinstalls the app.
import type { NexusBuildStatus } from "@t3tools/contracts";
import { useEffect, useState } from "react";

import { cn } from "~/lib/utils";
import {
  getNexusBuildBridge,
  nexusBuildStatusAtom,
  refreshNexusBuildStatus,
} from "~/state/nexusBuild";
import { useEnvironmentQuery } from "~/state/query";
import { formatRelativeTimeLabel } from "~/timestampFormat";
import { NexusWordmark } from "../NexusWordmark";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { PreviewCard, PreviewCardPopup, PreviewCardTrigger } from "../ui/preview-card";

const UNAVAILABLE_REASONS: Record<NonNullable<NexusBuildStatus["updateUnavailable"]>, string> = {
  development: "This is a development build; it reloads as you edit.",
  "no-source": "This build doesn't record which checkout it came from.",
  "not-on-nexus": "Update builds the checkout, which isn't on the nexus branch.",
  "uncommitted-changes": "Update builds the checkout, which has uncommitted changes.",
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** A row that shows the commit's whole message, author and date on hover. */
function PendingCommit({ commit }: { commit: NexusBuildStatus["pending"][number] }) {
  return (
    <PreviewCard>
      <PreviewCardTrigger
        delay={250}
        closeDelay={120}
        render={<li className="flex min-w-0 cursor-default gap-2 rounded-sm hover:bg-accent" />}
      >
        <code className="shrink-0 font-mono text-muted-foreground">{commit.hash}</code>
        <span className="truncate">{commit.subject}</span>
      </PreviewCardTrigger>
      <PreviewCardPopup side="right" align="start" className="w-96 max-w-[calc(100vw-2rem)]">
        <div className="flex max-h-96 flex-col gap-2 overflow-y-auto p-3 text-xs">
          <div className="font-medium text-sm">{commit.subject}</div>
          {commit.body ? (
            <div className="whitespace-pre-wrap break-words text-muted-foreground">
              {commit.body}
            </div>
          ) : null}
          <div className="text-muted-foreground">
            <code className="font-mono">{commit.hash}</code>
            {commit.author ? ` · ${commit.author}` : ""}
            {commit.date ? ` · ${formatRelativeTimeLabel(commit.date)}` : ""}
          </div>
        </div>
      </PreviewCardPopup>
    </PreviewCard>
  );
}

function BuildDetails({ status }: { status: NexusBuildStatus }) {
  const [requested, setRequested] = useState(false);
  const updating = status.updating || requested;
  const behind = status.behind;
  const built =
    status.updateUnavailable === "development"
      ? "Running from source"
      : status.builtAt
        ? `Built ${formatRelativeTimeLabel(status.builtAt)}`
        : "Built at an unknown time";

  const update = () => {
    const bridge = getNexusBuildBridge();
    if (!bridge || updating) return;
    setRequested(true);
    void bridge
      .update()
      .then(refreshNexusBuildStatus)
      .catch(() => setRequested(false));
  };

  return (
    <div className="flex w-72 flex-col gap-3 text-sm">
      <div className="flex flex-col gap-0.5">
        <div className="font-medium">
          {status.updateUnavailable === "development"
            ? "Nexus (development)"
            : `Nexus ${status.version}`}
        </div>
        <div className="text-muted-foreground text-xs">
          {built}
          {status.commit ? (
            <>
              {" · "}
              <code className="font-mono">{status.commit.slice(0, 10)}</code>
            </>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <div>
          {behind === null
            ? "Can't compare with the nexus branch."
            : behind === 0
              ? "Up to date with the nexus branch."
              : `${plural(behind, "commit")} behind the nexus branch:`}
        </div>
        {status.pending.length > 0 ? (
          <ul className="flex flex-col gap-1 text-xs">
            {status.pending.map((commit) => (
              <PendingCommit key={commit.hash} commit={commit} />
            ))}
            {behind !== null && behind > status.pending.length ? (
              <li className="text-muted-foreground">
                and {plural(behind - status.pending.length, "more commit")}
              </li>
            ) : null}
          </ul>
        ) : null}
      </div>

      {status.lastError && !updating ? (
        <div className="text-destructive text-xs">
          The last update failed: {status.lastError} The full log is in
          ~/Library/Logs/Nexus/build.log.
        </div>
      ) : null}

      {updating ? (
        <div className="text-muted-foreground text-xs">
          Building. Nexus will quit and reopen when it's ready, in a few minutes.
        </div>
      ) : status.updateUnavailable ? (
        <div className="text-muted-foreground text-xs">
          {UNAVAILABLE_REASONS[status.updateUnavailable]}
        </div>
      ) : (
        <Button
          size="sm"
          variant={behind !== null && behind > 0 ? "default" : "outline"}
          onClick={update}
        >
          {behind !== null && behind > 0 ? "Update" : "Rebuild"}
        </Button>
      )}
    </div>
  );
}

export function NexusBuildPopover({
  className,
  onBackdrop,
}: {
  className: string;
  onBackdrop: boolean;
}) {
  const query = useEnvironmentQuery(nexusBuildStatusAtom);
  const status = query.data;
  const building = status?.updating === true;
  const stale =
    !building && status?.behind !== null && status?.behind !== undefined && status.behind > 0;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a timer re-reading the desktop process's build state while it builds, so a failed build clears the indicator.
  useEffect(() => {
    if (!building) return;
    const timer = setInterval(refreshNexusBuildStatus, 5_000);
    return () => clearInterval(timer);
  }, [building]);

  return (
    <Popover
      onOpenChange={(open) => {
        if (open) refreshNexusBuildStatus();
      }}
    >
      <PopoverTrigger
        aria-label={
          building
            ? "Nexus build, updating"
            : stale
              ? "Nexus build, updates available"
              : "Nexus build"
        }
        render={
          <button
            type="button"
            className={cn(
              className,
              // Padding for the hover background, pulled left so the wordmark stays in place.
              "ml-[calc(var(--workspace-titlebar-content-left)-0.375rem)] gap-1.5 px-1.5 transition-colors",
              onBackdrop
                ? "hover:bg-white/10 data-[popup-open]:bg-white/10"
                : "hover:bg-accent data-[popup-open]:bg-accent",
            )}
          />
        }
      >
        <span className="inline-flex min-w-0 items-center py-1 text-sm">
          <NexusWordmark
            aria-hidden
            className="h-[1.3cap] w-auto shrink-0"
            xClassName={building ? "fill-primary" : undefined}
          />
        </span>
        {stale ? <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-primary" /> : null}
      </PopoverTrigger>
      <PopoverPopup side="bottom" align="start">
        {status ? (
          <BuildDetails status={status} />
        ) : (
          <div className="w-72 text-muted-foreground text-sm">
            {query.error ?? "Reading this build..."}
          </div>
        )}
      </PopoverPopup>
    </Popover>
  );
}

export const hasNexusBuild = () => getNexusBuildBridge() !== undefined;
