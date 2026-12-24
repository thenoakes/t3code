import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { T, useGT, useMessages } from "gt-react";
import { CheckIcon, ChevronDownIcon, ChevronRightIcon, CopyIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { useClientSettings } from "~/hooks/useSettings";
import { cn } from "~/lib/utils";
import { gitGraphEnvironment } from "~/state/gitGraph";
import { useEnvironmentQuery } from "~/state/query";
import { formatFullTimestamp } from "~/timestampFormat";

import { Button } from "../../ui/button";
import { SharedTooltipTrigger } from "../../ui/shared-tooltip";
import { Spinner } from "../../ui/spinner";
import { CommitMessageText, type OpenCommitReference } from "../CommitMessageText";
import type { CommitReferenceContext } from "../commitReferences";
import { GitGraphFiles } from "./GitGraphFiles";

export function GitGraphCommitDetails(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly hash: string;
  readonly references: CommitReferenceContext;
  readonly onOpenReference: OpenCommitReference;
  readonly onJump: (hash: string) => void;
  readonly onClose: () => void;
}) {
  const { environmentId, cwd, hash } = props;
  const gt = useGT();
  const messages = useMessages();
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const details = useEnvironmentQuery(
    gitGraphEnvironment.commitDetails({ environmentId, input: { cwd, hash } }),
    messages,
  );
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  const commit = details.data;
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs">
      <div className="flex shrink-0 items-start gap-2 px-3 pt-2">
        {commit === null ? (
          <div className="min-w-0 flex-1 text-muted-foreground">
            {details.error ?? <Spinner size="sm" tone="muted" />}
          </div>
        ) : (
          // The subject toggles too, but sits outside the button so its links stay links.
          <div
            className="flex min-w-0 flex-1 cursor-default items-start gap-1"
            onClick={() => setExpanded((current) => !current)}
          >
            <button
              type="button"
              aria-expanded={expanded}
              aria-label={expanded ? gt`Hide commit message` : gt`Show commit message`}
              className="shrink-0"
            >
              {expanded ? (
                <ChevronDownIcon className="mt-0.5 size-4 text-muted-foreground" />
              ) : (
                <ChevronRightIcon className="mt-0.5 size-4 text-muted-foreground" />
              )}
            </button>
            <span
              className={cn("min-w-0 font-medium text-sm", expanded ? "break-words" : "truncate")}
            >
              <CommitMessageText
                text={commitSubject(commit.message)}
                references={props.references}
                onOpenReference={props.onOpenReference}
              />
            </span>
          </div>
        )}
        <SharedTooltipTrigger
          render={
            <Button
              type="button"
              size="icon-micro"
              variant="ghost"
              aria-label={gt`Close commit details`}
              onClick={props.onClose}
            />
          }
          label={gt`Close commit details`}
        >
          <XIcon />
        </SharedTooltipTrigger>
      </div>
      {commit === null ? null : (
        <>
          {expanded ? null : (
            <div className="flex min-w-0 shrink-0 items-center gap-1.5 ps-8 pe-3 pb-1.5 text-muted-foreground">
              <span className="min-w-0 truncate text-foreground">{commit.author}</span>
              <span aria-hidden>·</span>
              <span className="shrink-0 font-mono">{commit.hash.slice(0, 7)}</span>
              <Button
                type="button"
                size="icon-micro"
                variant="ghost"
                aria-label={gt`Copy commit hash`}
                onClick={() => copyToClipboard(commit.hash, undefined)}
              >
                {isCopied ? <CheckIcon /> : <CopyIcon />}
              </Button>
              {commit.parents.map((parent) => (
                <button
                  key={parent}
                  type="button"
                  aria-label={gt`Go to parent ${{ hash: parent.slice(0, 7) }}`}
                  className="shrink-0 font-mono text-primary hover:underline"
                  onClick={() => props.onJump(parent)}
                >
                  ↑{parent.slice(0, 7)}
                </button>
              ))}
              <span className="ms-auto shrink-0 tabular-nums">
                {formatFullTimestamp(commit.authoredAt, timestampFormat)}
              </span>
            </div>
          )}
          <div
            hidden={!expanded}
            className="max-h-1/2 shrink-0 overflow-y-auto ps-8 pe-3 pt-1 pb-2"
          >
            <div className="flex flex-col gap-2">
              {commitBody(commit.message) ? (
                <p className="whitespace-pre-wrap break-words text-muted-foreground">
                  <CommitMessageText
                    text={commitBody(commit.message)}
                    references={props.references}
                    onOpenReference={props.onOpenReference}
                  />
                </p>
              ) : null}
              <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-muted-foreground">
                <dt>
                  <T>Author</T>
                </dt>
                <PersonLine
                  name={commit.author}
                  email={commit.authorEmail}
                  date={formatFullTimestamp(commit.authoredAt, timestampFormat)}
                />
                <dt>
                  <T>Committer</T>
                </dt>
                <PersonLine
                  name={commit.committer}
                  email={commit.committerEmail}
                  date={formatFullTimestamp(commit.committedAt, timestampFormat)}
                />
                <dt>
                  <T>Commit</T>
                </dt>
                <dd className="flex min-w-0 items-center gap-1 text-foreground">
                  <span className="truncate font-mono">{commit.hash}</span>
                  <Button
                    type="button"
                    size="icon-micro"
                    variant="ghost"
                    aria-label={gt`Copy commit hash`}
                    onClick={() => copyToClipboard(commit.hash, undefined)}
                  >
                    {isCopied ? <CheckIcon /> : <CopyIcon />}
                  </Button>
                </dd>
                {commit.parents.length > 0 ? (
                  <>
                    <dt>
                      <T>Parents</T>
                    </dt>
                    <dd className="flex min-w-0 flex-wrap gap-1.5">
                      {commit.parents.map((parent) => (
                        <button
                          key={parent}
                          type="button"
                          className="font-mono text-primary hover:underline"
                          onClick={() => props.onJump(parent)}
                        >
                          {parent.slice(0, 7)}
                        </button>
                      ))}
                    </dd>
                  </>
                ) : null}
              </dl>
            </div>
          </div>
          <GitGraphFiles
            environmentId={environmentId}
            previewInput={{ cwd, commitSha: hash, metadataOnly: true }}
          />
        </>
      )}
    </div>
  );
}

function PersonLine(props: {
  readonly name: string;
  readonly email: string;
  readonly date: string;
}) {
  return (
    <dd className="flex min-w-0 gap-1.5 text-foreground">
      <span className="shrink-0">{props.name}</span>
      <span className="min-w-0 truncate text-muted-foreground">{props.email}</span>
      <span className="ms-auto shrink-0 text-muted-foreground tabular-nums">{props.date}</span>
    </dd>
  );
}

const commitSubject = (message: string) => message.split("\n", 1)[0] ?? "";

const commitBody = (message: string) => {
  const newline = message.indexOf("\n");
  return newline < 0 ? "" : message.slice(newline + 1).trim();
};
