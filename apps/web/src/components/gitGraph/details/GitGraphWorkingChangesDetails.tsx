import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { GitGraphWorkingChanges } from "@t3tools/contracts/gitGraph";
import { useGT } from "gt-react";
import { XIcon } from "lucide-react";

import { Button } from "../../ui/button";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { WorkingChangesChips } from "../GitGraphWorkingChangesRow";
import { GitGraphFiles } from "./GitGraphFiles";

/** The uncommitted changes against HEAD, staged and unstaged together, as the Diff panel shows them. */
export function GitGraphWorkingChangesDetails(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly changes: GitGraphWorkingChanges;
  readonly statusDetail: string;
  readonly onOpen: () => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs">
      <div className="flex shrink-0 items-center gap-1.5 px-3 pt-2 pb-1.5">
        <span className="min-w-0 truncate font-medium text-sm">{gt`Uncommitted changes`}</span>
        <WorkingChangesChips changes={props.changes} />
        <Button
          type="button"
          size="xs"
          variant="outline"
          className="ms-auto"
          onClick={props.onOpen}
        >
          {gt`Open in Diff panel`}
        </Button>
        <SharedTooltipTrigger
          render={
            <Button
              type="button"
              size="icon-micro"
              variant="ghost"
              aria-label={gt`Close uncommitted changes`}
              onClick={props.onClose}
            />
          }
          label={gt`Close uncommitted changes`}
        >
          <XIcon />
        </SharedTooltipTrigger>
      </div>
      <GitGraphFiles
        environmentId={props.environmentId}
        previewInput={{ cwd: props.cwd, sourceKind: "working-tree", metadataOnly: true }}
        sourceKind="working-tree"
        revisionDetail={props.statusDetail}
      />
    </div>
  );
}
