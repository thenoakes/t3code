/* oxlint-disable t3code/no-untranslated-copy -- Fork: Nexus-only maintainer UI, English only. */
// Fork: the Nexus wordmark opens this build's details: when it was built, how far it is behind
// the checkout's nexus branch and origin/nexus, and an Update button that pulls and rebuilds,
// showing each stage, then waits for Restart to reinstall the app.
import type { NexusBuildPhase, NexusBuildStatus } from "@t3tools/contracts/forkNexusBuild";
import { useAtomValue } from "@effect/atom-react";
import { CheckIcon } from "lucide-react";
import { mSource } from "gt-react";
import { useEffect, useState } from "react";

import { ensureLocalApi } from "~/localApi";
import { cn } from "~/lib/utils";
import {
  getNexusBuildBridge,
  localRunningThreadCountAtom,
  nexusBuildStatusAtom,
  refreshNexusBuildStatus,
} from "~/state/nexusBuild";
import { useEnvironmentQuery } from "~/state/query";
import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import { FORK_DOWNLOAD_URL, UPSTREAM_PRODUCT_NAME } from "@t3tools/shared/forkBrand";
import { NexusWordmark } from "../NexusWordmark";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { PreviewCard, PreviewCardPopup, PreviewCardTrigger } from "../ui/preview-card";

const UNAVAILABLE_REASONS: Record<NonNullable<NexusBuildStatus["updateUnavailable"]>, string> = {
  development: "This is a development build; it reloads as you edit.",
  "no-source": "To update, download the newest release and replace the app.",
  "not-on-nexus": "Update builds the checkout, which isn't on the nexus branch.",
  "uncommitted-changes": "Update builds the checkout, which has uncommitted changes.",
  "unsupported-platform":
    "Update builds and installs the Mac app; on this platform, rebuild by hand.",
};

const BUILD_STAGES: ReadonlyArray<readonly [NexusBuildPhase, string]> = [
  ["fetching", "Fetch"],
  ["dependencies", "Dependencies"],
  ["compiling", "Compile"],
  ["staging", "Stage"],
  ["packaging", "Package and sign"],
  ["verifying", "Verify"],
];

const PHASE_LABELS: Record<NexusBuildPhase, string> = {
  fetching: "fetching",
  dependencies: "installing dependencies",
  compiling: "compiling",
  staging: "staging",
  packaging: "packaging",
  verifying: "verifying",
  ready: "waiting to restart",
  restarting: "restarting",
};

const LOG_PATH = "~/Library/Logs/Nexus/build.log";

const formatElapsed = (fromIso: string, now: number) => {
  const seconds = Math.max(0, Math.floor((now - Date.parse(fromIso)) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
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
            {commit.date ? ` · ${formatRelativeTimeLabel(commit.date, mSource)}` : ""}
          </div>
        </div>
      </PreviewCardPopup>
    </PreviewCard>
  );
}

function BuildStages({ progress }: { progress: NonNullable<NexusBuildStatus["progress"]> }) {
  const [now, setNow] = useState(() => Date.now());
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a clock for the elapsed times while the popover is open.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  const current = BUILD_STAGES.findIndex(([phase]) => phase === progress.phase);

  return (
    <div className="flex flex-col gap-2">
      <div className="flex justify-between text-xs">
        <span className="font-medium">Updating</span>
        <span className="font-mono text-muted-foreground tabular-nums">
          {formatElapsed(progress.startedAt, now)}
        </span>
      </div>
      <ol className="flex flex-col gap-1 text-xs">
        {BUILD_STAGES.map(([phase, label], index) => {
          const done = index < current;
          const active = index === current;
          return (
            <li
              key={phase}
              className={cn(
                "flex items-center gap-2",
                !done && !active && "text-muted-foreground",
                active && "font-medium",
              )}
            >
              <span className="flex size-3.5 shrink-0 items-center justify-center">
                {done ? (
                  <CheckIcon className="size-3.5 text-muted-foreground" />
                ) : (
                  <span
                    className={cn(
                      "size-1.5 rounded-full",
                      active ? "bg-primary" : "bg-muted-foreground/40",
                    )}
                  />
                )}
              </span>
              <span className="flex-1">{label}</span>
              {active ? (
                <span className="font-mono text-muted-foreground tabular-nums">
                  {formatElapsed(progress.phaseStartedAt, now)}
                </span>
              ) : null}
            </li>
          );
        })}
      </ol>
      {progress.tail.length > 0 ? (
        <div className="break-all font-mono text-2xs text-muted-foreground line-clamp-2">
          {progress.tail.at(-1)}
        </div>
      ) : null}
    </div>
  );
}

function RestartPrompt({ onRestart, restarting }: { onRestart: () => void; restarting: boolean }) {
  const running = useAtomValue(localRunningThreadCountAtom);
  return (
    <div className="flex flex-col gap-2">
      <div className="text-xs">
        Built and ready. Nexus quits, installs it and reopens.
        {running > 0 ? ` ${plural(running, "thread")} running here will be interrupted.` : null}
      </div>
      <Button
        size="sm"
        variant={running > 0 ? "destructive-outline" : "default"}
        disabled={restarting}
        onClick={onRestart}
      >
        {restarting ? "Restarting..." : running > 0 ? "Restart anyway" : "Restart now"}
      </Button>
    </div>
  );
}

function FailureDetails({ failure }: { failure: NonNullable<NexusBuildStatus["failure"]> }) {
  return (
    <div className="flex flex-col gap-1.5 text-xs">
      <div className="text-destructive">
        Update failed while {PHASE_LABELS[failure.phase]}: {failure.message}
      </div>
      {failure.tail.length > 0 ? (
        <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-muted p-2 font-mono text-2xs text-muted-foreground">
          {failure.tail.join("\n")}
        </pre>
      ) : null}
      <div className="text-muted-foreground">Full log: {LOG_PATH}</div>
    </div>
  );
}

function BuildDetails({ status }: { status: NexusBuildStatus }) {
  const [requested, setRequested] = useState(false);
  const progress = status.progress;
  const updating = status.updating || requested;
  const behind = status.behind;
  const built =
    status.updateUnavailable === "development"
      ? "Running from source"
      : status.builtAt
        ? `Built ${formatRelativeTimeLabel(status.builtAt, mSource)}`
        : "Built at an unknown time";

  const update = () => {
    const bridge = getNexusBuildBridge();
    if (!bridge || updating) return;
    setRequested(true);
    void bridge
      .update()
      .then(refreshNexusBuildStatus)
      .finally(() => setRequested(false));
  };

  const restart = () => {
    const bridge = getNexusBuildBridge();
    if (!bridge) return;
    void bridge.restart().then(refreshNexusBuildStatus, refreshNexusBuildStatus);
  };

  const ready = progress?.phase === "ready" || progress?.phase === "restarting";

  return (
    <div className="flex w-72 flex-col gap-3 text-sm">
      <div className="flex flex-col gap-0.5">
        <div className="font-medium">
          {status.updateUnavailable === "development"
            ? "Nexus (development)"
            : `Nexus ${status.nexusVersion ?? status.version}`}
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
        <div className="text-muted-foreground text-xs">
          Based on {UPSTREAM_PRODUCT_NAME} {status.version}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <div>
          {behind === null
            ? status.updateUnavailable === "no-source"
              ? "Downloaded build."
              : "Can't compare with the nexus branch."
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

      {status.failure ? <FailureDetails failure={status.failure} /> : null}

      {progress && ready ? (
        <RestartPrompt onRestart={restart} restarting={progress.phase === "restarting"} />
      ) : progress ? (
        <BuildStages progress={progress} />
      ) : updating ? (
        <div className="text-muted-foreground text-xs">Starting...</div>
      ) : status.updateUnavailable ? (
        <div className="text-muted-foreground text-xs">
          {UNAVAILABLE_REASONS[status.updateUnavailable]}
          {status.updateUnavailable === "no-source" ? (
            <Button
              size="sm"
              variant="outline"
              className="mt-2 w-full"
              onClick={() => void ensureLocalApi().shell.openExternal(FORK_DOWNLOAD_URL)}
            >
              Open releases
            </Button>
          ) : null}
        </div>
      ) : (
        <Button
          size="sm"
          variant={behind !== null && behind > 0 ? "default" : "outline"}
          onClick={update}
        >
          {status.failure ? "Retry" : behind !== null && behind > 0 ? "Update" : "Rebuild"}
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
  const phase = status?.progress?.phase;
  const ready = phase === "ready" || phase === "restarting";
  const building = status?.updating === true && !ready;
  const stale =
    !building &&
    !ready &&
    status?.behind !== null &&
    status?.behind !== undefined &&
    status.behind > 0;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a timer re-reading the desktop process's build state while it builds, so stages advance and a failed build clears the indicator.
  useEffect(() => {
    if (!building) return;
    const timer = setInterval(refreshNexusBuildStatus, 2_000);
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
            : ready
              ? "Nexus build, ready to restart"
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
        {stale || ready ? (
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-primary" />
        ) : null}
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
