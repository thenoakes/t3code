// Fork: pull request and issue references in commit messages, as links.
import type { IssueTrackerConnectionList } from "@t3tools/contracts/issue";
import type { RepositoryIdentity } from "@t3tools/contracts/environment";

export interface CommitReferenceContext {
  /** The repository's web page, when it is on GitHub; `#123` is a pull request there. */
  readonly githubUrl: string | null;
  /** Linear team key (upper case) to the issue URL prefix of the workspace that reads it. */
  readonly linearTeams: ReadonlyMap<string, string>;
}

/** A run of the message from offset `at`; `url` is null for plain text. */
export interface MessagePart {
  readonly at: number;
  readonly text: string;
  readonly url: string | null;
}

export const NO_REFERENCES: CommitReferenceContext = { githubUrl: null, linearTeams: new Map() };

export function commitReferenceContext(
  identity: RepositoryIdentity | null | undefined,
  trackers: IssueTrackerConnectionList | null | undefined,
): CommitReferenceContext {
  // The canonical key is the repository's host and path: `github.com/owner/repo`.
  const githubUrl =
    identity?.provider === "github"
      ? (identity.webUrl ?? `https://${identity.canonicalKey}`).replace(/\/+$/, "")
      : null;
  const linearTeams = new Map<string, string>();
  for (const connection of [...(trackers?.trackers ?? []), ...(trackers?.accounts ?? [])]) {
    if (connection.tracker !== "linear" || !connection.workspace) continue;
    const prefix = `https://${connection.host}/${connection.workspace}/issue/`;
    for (const scope of connection.scopes) {
      const team = scope.key.toUpperCase();
      if (!linearTeams.has(team)) linearTeams.set(team, prefix);
    }
  }
  return { githubUrl, linearTeams };
}

// `owner/repo#12` or `#12`, not inside a word or an HTML entity; then `ENG-12`, which a branch
// name may follow with `-title`.
const REFERENCE =
  /(?<![\w&/.-])(?:([\w.-]+\/[\w.-]+))?#(\d+)\b|(?<![\w-])([A-Za-z][A-Za-z0-9]*)-(\d+)(?!\w)/g;

/** `text` split into plain runs and the references in it that `context` can link. */
export function linkCommitReferences(text: string, context: CommitReferenceContext): MessagePart[] {
  if (context.githubUrl === null && context.linearTeams.size === 0) {
    return [{ at: 0, text, url: null }];
  }
  const parts: MessagePart[] = [];
  let from = 0;
  for (const match of text.matchAll(REFERENCE)) {
    const [whole, repository, number, team, teamNumber] = match;
    const url =
      number !== undefined
        ? context.githubUrl === null
          ? null
          : repository === undefined
            ? `${context.githubUrl}/pull/${number}`
            : `${new URL(context.githubUrl).origin}/${repository}/pull/${number}`
        : team !== undefined && context.linearTeams.has(team.toUpperCase())
          ? `${context.linearTeams.get(team.toUpperCase())}${team.toUpperCase()}-${teamNumber}`
          : null;
    if (url === null) continue;
    if (match.index > from)
      parts.push({ at: from, text: text.slice(from, match.index), url: null });
    parts.push({ at: match.index, text: whole, url });
    from = match.index + whole.length;
  }
  if (from < text.length) parts.push({ at: from, text: text.slice(from), url: null });
  return parts;
}
