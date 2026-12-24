// Fork: a GitHub Actions run's or job's status, in the pull request checks' colors.
import type { GithubRunStatus } from "@t3tools/contracts/githubRuns";
import { msg, useMessages } from "gt-react";
import {
  CircleCheckIcon,
  CircleDashedIcon,
  CircleDotIcon,
  CirclePauseIcon,
  CircleSlashIcon,
  CircleXIcon,
} from "lucide-react";

import { cn } from "~/lib/utils";

const ATTENTION = "text-amber-600 dark:text-amber-400/90";
const QUIET = "text-muted-foreground";

const PRESENTATION = {
  queued: { label: msg("Queued"), Icon: CircleDashedIcon, tone: ATTENTION },
  waiting: { label: msg("Waiting for approval"), Icon: CirclePauseIcon, tone: ATTENTION },
  running: { label: msg("Running"), Icon: CircleDotIcon, tone: ATTENTION },
  success: { label: msg("Succeeded"), Icon: CircleCheckIcon, tone: "text-success" },
  failure: { label: msg("Failed"), Icon: CircleXIcon, tone: "text-destructive" },
  cancelled: { label: msg("Cancelled"), Icon: CircleSlashIcon, tone: QUIET },
  skipped: { label: msg("Skipped"), Icon: CircleSlashIcon, tone: QUIET },
  neutral: { label: msg("Finished"), Icon: CircleCheckIcon, tone: QUIET },
} as const satisfies Record<GithubRunStatus, unknown>;

export function useGithubRunStatusLabel() {
  const messages = useMessages();
  return (status: GithubRunStatus) => messages(PRESENTATION[status].label);
}

export function GithubRunStatusIcon(props: {
  readonly status: GithubRunStatus;
  readonly className?: string;
}) {
  const label = useGithubRunStatusLabel();
  const { Icon, tone } = PRESENTATION[props.status];
  return (
    <Icon
      role="img"
      aria-label={label(props.status)}
      className={cn("size-4 shrink-0", tone, props.className)}
    />
  );
}
