import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { GitGraphStash } from "@t3tools/contracts/gitGraph";
import type { ReviewDiffPreviewInput } from "@t3tools/contracts/review";
import { useGT, useMessages } from "gt-react";
import { ArchiveIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { useClientSettings } from "~/hooks/useSettings";
import { useEnvironmentQuery } from "~/state/query";
import { reviewEnvironment } from "~/state/review";
import { formatFullTimestamp } from "~/timestampFormat";

import { Button } from "../../ui/button";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { Toggle, ToggleGroup } from "../../ui/toggle-group";
import type { GitGraphStashAction } from "../gitGraphContextMenu";
import { GitGraphFiles } from "./GitGraphFiles";

type StashPart = "staged" | "unstaged" | "untracked";

// A stash is three commits: the index on the base, the work tree on the index, and untracked
// files with no parent, so each part is one of their diffs.
function partInput(cwd: string, stash: GitGraphStash, part: StashPart): ReviewDiffPreviewInput {
  if (part === "staged") {
    return { cwd, commitSha: stash.indexHash, compareFromSha: stash.base, metadataOnly: true };
  }
  if (part === "unstaged") {
    return { cwd, commitSha: stash.hash, compareFromSha: stash.indexHash, metadataOnly: true };
  }
  return { cwd, commitSha: stash.untrackedHash ?? stash.hash, metadataOnly: true };
}

function usePartFileCount(
  environmentId: EnvironmentId,
  input: ReviewDiffPreviewInput | null,
): number | null {
  const messages = useMessages();
  const preview = useEnvironmentQuery(
    input === null ? null : reviewEnvironment.diffPreview({ environmentId, input }),
    messages,
  );
  return preview.data?.sources.find((source) => source.kind === "commit")?.files?.length ?? null;
}

/** A stash's staged, unstaged and untracked changes, one part at a time. */
export function GitGraphStashDetails(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly stash: GitGraphStash;
  readonly canWrite: boolean;
  readonly pending: boolean;
  readonly onAction: (action: GitGraphStashAction, stash: GitGraphStash) => void;
  readonly onClose: () => void;
}) {
  const { environmentId, cwd, stash } = props;
  const gt = useGT();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const counts = {
    staged: usePartFileCount(environmentId, partInput(cwd, stash, "staged")),
    unstaged: usePartFileCount(environmentId, partInput(cwd, stash, "unstaged")),
    untracked: usePartFileCount(
      environmentId,
      stash.untrackedHash === null ? null : partInput(cwd, stash, "untracked"),
    ),
  };
  const parts: StashPart[] =
    stash.untrackedHash === null ? ["staged", "unstaged"] : ["staged", "unstaged", "untracked"];
  const [chosen, setChosen] = useState<StashPart | null>(null);
  // Until one is picked, the first part with changes once their counts arrive.
  const part = chosen ?? parts.find((candidate) => (counts[candidate] ?? 0) > 0) ?? "unstaged";
  const labels: Record<StashPart, string> = {
    staged: gt`Staged`,
    unstaged: gt`Unstaged`,
    untracked: gt`Untracked`,
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs">
      <div className="flex shrink-0 items-start gap-2 px-3 pt-2">
        <ArchiveIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate font-medium text-sm">{stash.message}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
            <span className="truncate">
              {stash.branch === null
                ? gt`Stashed with HEAD detached`
                : gt`Stashed on ${{ branch: stash.branch }}`}
            </span>
            <span aria-hidden>·</span>
            <span className="shrink-0 font-mono">{stash.hash.slice(0, 7)}</span>
            <span className="ms-auto shrink-0 tabular-nums">
              {formatFullTimestamp(stash.createdAt, timestampFormat)}
            </span>
          </span>
        </div>
        <SharedTooltipTrigger
          render={
            <Button
              type="button"
              size="icon-micro"
              variant="ghost"
              aria-label={gt`Close stash`}
              onClick={props.onClose}
            />
          }
          label={gt`Close stash`}
        >
          <XIcon />
        </SharedTooltipTrigger>
      </div>
      <div className="flex shrink-0 items-center gap-1.5 px-3 pt-1.5 pb-1.5">
        <ToggleGroup
          aria-label={gt`Stash part`}
          value={[part]}
          onValueChange={(next) => {
            const value = next[0];
            if (value === "staged" || value === "unstaged" || value === "untracked") {
              setChosen(value);
            }
          }}
        >
          {parts.map((candidate) => (
            <Toggle key={candidate} value={candidate}>
              {labels[candidate]}
              {counts[candidate] === null ? null : (
                <span className="text-muted-foreground tabular-nums">{counts[candidate]}</span>
              )}
            </Toggle>
          ))}
        </ToggleGroup>
        {props.canWrite ? (
          <span className="ms-auto flex shrink-0 items-center gap-1.5">
            <Button
              type="button"
              size="xs"
              variant="outline"
              disabled={props.pending}
              onClick={() => props.onAction("apply", stash)}
            >
              {gt`Apply`}
            </Button>
            <Button
              type="button"
              size="xs"
              disabled={props.pending}
              onClick={() => props.onAction("pop", stash)}
            >
              {gt`Pop`}
            </Button>
          </span>
        ) : null}
      </div>
      <GitGraphFiles environmentId={environmentId} previewInput={partInput(cwd, stash, part)} />
    </div>
  );
}
