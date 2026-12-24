// Fork: GitHub Actions runs that need a look, in the thread details card. Shows nothing while
// every workflow outside pull requests last passed and none is running.
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { formatRelativeTimeLabel } from "@t3tools/client-runtime/relative-time";
import { useGT, useMessages } from "gt-react";
import { memo } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useRightPanelStore } from "../../rightPanelStore";
import { githubRunsEnvironment } from "../../state/githubRuns";
import { useEnvironmentQuery } from "../../state/query";
import { notableRuns } from "../githubRuns/githubRuns.logic";
import { GithubRunStatusIcon, useGithubRunStatusLabel } from "../githubRuns/GithubRunStatusIcon";
import { useGithubRunsViewStore } from "../githubRuns/githubRunsViewStore";
import { ThreadDetailsControl } from "./ThreadDetailsControl";
import { ThreadDetailsSection } from "./ThreadDetailsSection";

const MAX_ROWS = 4;

export const ThreadDetailsGithubRuns = memo(function ThreadDetailsGithubRuns(props: {
  readonly environmentId: EnvironmentId;
  readonly threadId: ScopedThreadRef["threadId"];
  readonly cwd: string;
}) {
  const { environmentId, threadId, cwd } = props;
  const gt = useGT();
  const messages = useMessages();
  const statusLabel = useGithubRunStatusLabel();
  const nowMs = Date.parse(useNowMinute());
  const { data } = useEnvironmentQuery(
    githubRunsEnvironment.state({ environmentId, input: { cwd } }),
  );
  const runs = data === null ? [] : notableRuns(data, nowMs);
  if (runs.length === 0) return null;
  const hidden = runs.length - MAX_ROWS;

  const open = (runId: number | null) => {
    const threadRef = { environmentId, threadId };
    if (runId !== null) useGithubRunsViewStore.getState().setOpenRun(threadRef, runId);
    useRightPanelStore.getState().open(threadRef, "github");
  };

  return (
    <ThreadDetailsSection headingId="thread-details-github-heading" title={gt`GitHub Actions`}>
      <ul className="m-0 list-none p-0">
        {runs.slice(0, MAX_ROWS).map((run) => (
          <li key={run.id}>
            <ThreadDetailsControl part="row" title={run.title} onClick={() => open(run.id)}>
              <GithubRunStatusIcon status={run.status} />
              <span className="min-w-0 flex-1 truncate" dir="auto">
                {run.workflowName}
              </span>
              <span className="shrink-0 text-xs font-normal text-muted-foreground tabular-nums">
                {run.status === "failure"
                  ? formatRelativeTimeLabel(run.startedAt, messages, nowMs)
                  : statusLabel(run.status)}
              </span>
            </ThreadDetailsControl>
          </li>
        ))}
        {hidden > 0 ? (
          <li>
            <ThreadDetailsControl part="row" tone="muted" onClick={() => open(null)}>
              {gt`${{ count: hidden }} more`}
            </ThreadDetailsControl>
          </li>
        ) : null}
      </ul>
    </ThreadDetailsSection>
  );
});
