// Fork: the Server hub tab's pure logic.
import {
  SERVER_HUB_IN_PROGRESS_STATUSES,
  SERVER_HUB_MARK_LETTERS_MAX,
  type ServerHubDefinition,
  type ServerHubMark,
  type ServerHubServer,
  type ServerHubState,
} from "@t3tools/contracts/serverHub";

const trimSlashes = (path: string) => path.replace(/[\\/]+$/, "");

const sameWorktree = (left: string, right: string) => trimSlashes(left) === trimSlashes(right);

/** The checkout's folder name, which tells rows apart when several checkouts are shown. */
export const worktreeName = (path: string) => trimSlashes(path).split(/[\\/]/).pop() ?? path;

export interface ServerHubRow {
  readonly server: ServerHubServer;
  /** The definition's name, or its key when the hub no longer lists it. */
  readonly name: string;
  /** `#2` for an extra copy of one definition in one checkout. */
  readonly copy: string | null;
  readonly inProgress: boolean;
  readonly failed: boolean;
}

/** The running servers of a checkout, or of every checkout, in the order the hub lists them. */
export function serverHubRows(
  status: NonNullable<ServerHubState["status"]>,
  cwd: string | undefined,
  showAll: boolean,
): ReadonlyArray<ServerHubRow> {
  const names = new Map(status.definitions.map((definition) => [definition.key, definition.name]));
  return status.running
    .filter((server) => showAll || cwd === undefined || sameWorktree(server.worktree, cwd))
    .map((server) => ({
      server,
      name: names.get(server.definition) ?? server.definition,
      copy: server.copy == null ? null : `#${server.copy}`,
      inProgress: SERVER_HUB_IN_PROGRESS_STATUSES.has(server.status),
      failed: server.status === "failed",
    }));
}

/** Running servers in other checkouts, so the toggle can say what it would show. */
export const hiddenRowCount = (
  status: NonNullable<ServerHubState["status"]>,
  cwd: string | undefined,
) =>
  cwd === undefined
    ? 0
    : status.running.filter((server) => !sameWorktree(server.worktree, cwd)).length;

/** A server URL without its scheme, query or hash, which can carry a sign-in token. */
export const displayAddress = (url: string) =>
  url
    .replace(/^https?:\/\//, "")
    .replace(/[?#].*$/, "")
    .replace(/\/$/, "");

/** Up to two initials of a definition's name, ignoring a trailing `(…)` qualifier. */
export function serverMonogram(name: string): string {
  const words = name
    .replace(/\(.*?\)/g, " ")
    .split(/[\s\-_/]+/)
    .filter((word) => /[\p{L}\p{N}]/u.test(word));
  const initials = words.slice(0, 2).map((word) => [...word][0]!.toUpperCase());
  return initials.join("") || "?";
}

/** A stable hue per definition key, so each server keeps its colour everywhere. */
export function serverHue(key: string): number {
  let hash = 0;
  for (const char of key) hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
  return hash % 360;
}

/** The hues a tile can be given; any hue reads in both themes, since lightness and chroma are fixed. */
export const SERVER_HUB_MARK_HUES = [25, 55, 95, 145, 175, 210, 250, 285, 320, 355] as const;

export interface ResolvedServerMark {
  readonly letters: string;
  readonly hue: number;
}

/** A definition's tile: what Settings chose for it, else its initials and hashed hue. */
export function resolveServerMark(
  marks: ReadonlyArray<ServerHubMark>,
  key: string,
  name: string,
): ResolvedServerMark {
  const mark = marks.find((entry) => entry.definition === key);
  return { letters: mark?.letters ?? serverMonogram(name), hue: mark?.hue ?? serverHue(key) };
}

/** Letters and digits only, upper-cased, cut to what a tile holds. */
export function normalizeMarkLetters(text: string): string {
  let letters = "";
  for (const char of text.toUpperCase()) {
    if (!/[\p{L}\p{N}]/u.test(char)) continue;
    if ((letters + char).length > SERVER_HUB_MARK_LETTERS_MAX) break;
    letters += char;
  }
  return letters;
}

/** The marks with one definition's replaced; an entry with nothing chosen is dropped. */
export function withServerMark(
  marks: ReadonlyArray<ServerHubMark>,
  key: string,
  change: { readonly letters: string; readonly hue: number | null },
): ReadonlyArray<ServerHubMark> {
  const others = marks.filter((entry) => entry.definition !== key);
  const letters = normalizeMarkLetters(change.letters);
  if (letters === "" && change.hue === null) return others;
  return [
    ...others,
    {
      definition: key,
      ...(letters === "" ? {} : { letters }),
      ...(change.hue === null ? {} : { hue: change.hue }),
    },
  ];
}

/** Definitions with nothing running in this checkout yet: the panel's one-click starts. */
export const startableDefinitions = (
  definitions: ReadonlyArray<ServerHubDefinition>,
  rows: ReadonlyArray<ServerHubRow>,
) => {
  const running = new Set(rows.map((row) => row.server.definition));
  return definitions.filter((definition) => !running.has(definition.key));
};

export const envToText = (env: Readonly<Record<string, string>>) =>
  Object.entries(env)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

/** `KEY=value` lines. Blank lines and `#` comments are skipped; a line without `=` is ignored. */
export function envFromText(text: string): Record<string, string> {
  const env: Record<string, string> = {};
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#")) continue;
    const equals = line.indexOf("=");
    if (equals <= 0) continue;
    env[line.slice(0, equals).trim()] = line.slice(equals + 1).trim();
  }
  return env;
}

export interface StartOptions {
  readonly envText: string;
  readonly install: boolean;
  readonly another: boolean;
}

/** What to send beyond the definition: only what differs from the hub's own defaults. */
export function startOptionsRequest(definition: ServerHubDefinition, options: StartOptions) {
  const env = envFromText(options.envText);
  const defaults = definition.env ?? {};
  const keys = new Set([...Object.keys(env), ...Object.keys(defaults)]);
  const changed = [...keys].some((key) => env[key] !== defaults[key]);
  return {
    ...(changed ? { env } : {}),
    ...(options.install ? {} : { install: false }),
    ...(options.another ? { another: true } : {}),
  };
}

/** What a thread's row says about the checkout's servers, as one string so a row re-renders only when it changes. */
export function serverHubBadgeKey(state: ServerHubState | null, cwd: string | null): string {
  if (state === null || state.status === null || cwd === null) return "";
  const rows = serverHubRows(state.status, cwd, false);
  if (rows.length === 0) return "";
  const failed = rows.filter((row) => row.failed).length;
  const progress = rows.filter((row) => row.inProgress).length;
  return `${rows.length}:${failed}:${progress}`;
}
