// Fork: commit message text with its pull request and issue references linked.
import type { MouseEvent, ReactNode } from "react";

import { type CommitReferenceContext, linkCommitReferences } from "./commitReferences";

export type OpenCommitReference = (event: MouseEvent<HTMLAnchorElement>, url: string) => void;

/** `text` with each case-insensitive occurrence of `query` marked. */
function highlighted(text: string, query: string | null, keyPrefix: string): ReactNode {
  if (!query) return text;
  const lower = text.toLowerCase();
  const needle = query.toLowerCase();
  const parts: ReactNode[] = [];
  let from = 0;
  for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, from)) {
    if (at > from) parts.push(text.slice(from, at));
    parts.push(
      <mark key={`${keyPrefix}:${at}`} className="rounded-xs bg-warning/40 text-foreground">
        {text.slice(at, at + needle.length)}
      </mark>,
    );
    from = at + needle.length;
  }
  parts.push(text.slice(from));
  return parts;
}

export function CommitMessageText(props: {
  readonly text: string;
  readonly references: CommitReferenceContext;
  readonly onOpenReference: OpenCommitReference;
  /** A search query to mark. */
  readonly highlight?: string | null;
}) {
  const query = props.highlight ?? null;
  const parts = linkCommitReferences(props.text, props.references).map((part) => {
    const key = String(part.at);
    const url = part.url;
    return url === null ? (
      <span key={key}>{highlighted(part.text, query, key)}</span>
    ) : (
      <a
        key={key}
        href={url}
        target="_blank"
        rel="noreferrer"
        className="text-primary hover:underline"
        onClick={(event) => props.onOpenReference(event, url)}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        {highlighted(part.text, query, key)}
      </a>
    );
  });
  return <>{parts}</>;
}
