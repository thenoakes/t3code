import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { GitGraphCommit } from "@t3tools/contracts/gitGraph";
import { useGT } from "gt-react";
import { XIcon } from "lucide-react";

import { Button } from "../../ui/button";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { GitGraphFiles } from "./GitGraphFiles";

/** The diff between two commits, from the older of the two to the newer. */
export function GitGraphRangeDetails(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly from: GitGraphCommit | string;
  readonly to: GitGraphCommit | string;
  readonly onOpen: () => void;
  readonly onClose: () => void;
}) {
  const { environmentId, cwd } = props;
  const gt = useGT();
  const from = typeof props.from === "string" ? { hash: props.from, subject: "" } : props.from;
  const to = typeof props.to === "string" ? { hash: props.to, subject: "" } : props.to;
  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs">
      <div className="flex shrink-0 items-center gap-2 ps-3 pe-3 pt-2 pb-1.5">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {[from, to].map((commit, index) => (
            <span key={commit.hash} className="flex min-w-0 items-center gap-1.5">
              <span className="w-8 shrink-0 text-muted-foreground">
                {index === 0
                  ? gt({ context: "diff from this commit" })`From`
                  : gt({ context: "diff to this commit" })`To`}
              </span>
              <span className="shrink-0 font-mono text-muted-foreground">
                {commit.hash.slice(0, 7)}
              </span>
              <span className="min-w-0 truncate">{commit.subject}</span>
            </span>
          ))}
        </div>
        <Button type="button" size="xs" variant="outline" onClick={props.onOpen}>
          {gt`Open in Diff panel`}
        </Button>
        <SharedTooltipTrigger
          render={
            <Button
              type="button"
              size="icon-micro"
              variant="ghost"
              aria-label={gt`Close comparison`}
              onClick={props.onClose}
            />
          }
          label={gt`Close comparison`}
        >
          <XIcon />
        </SharedTooltipTrigger>
      </div>
      <GitGraphFiles
        environmentId={environmentId}
        previewInput={{ cwd, commitSha: to.hash, compareFromSha: from.hash, metadataOnly: true }}
      />
    </div>
  );
}
