// Fork: the Git graph panel's pure parts: lane layout, ref labels, paging and selection.
import type { GitGraphCommit, GitGraphLogResult, GitGraphRef } from "@t3tools/contracts";

export const GIT_GRAPH_COLOR_COUNT = 8;
const GIT_GRAPH_MAX_LANES = 10;

interface Lane {
  /** The commit this line runs down to. */
  readonly target: string;
  readonly color: number;
}

/** Lines open below the last laid-out row, so the next page continues them. */
export interface GraphLayoutState {
  readonly lanes: ReadonlyArray<Lane | null>;
  /** Lines that broke off for want of a column, waiting for their commit. */
  readonly parked: ReadonlyArray<Lane>;
  readonly nextColor: number;
}

export const EMPTY_GRAPH_STATE: GraphLayoutState = { lanes: [], parked: [], nextColor: 0 };

interface Line {
  readonly column: number;
  readonly color: number;
}

/** Everything one row draws, so a row never reads its neighbours. */
export interface GraphRow {
  readonly column: number;
  readonly color: number;
  /** Straight lines through the row for other commits. */
  readonly passing: ReadonlyArray<Line>;
  /** Lines from children above, entering the node from `column`. */
  readonly incoming: ReadonlyArray<Line>;
  /** Lines to parents below, leaving the node toward `column`. */
  readonly outgoing: ReadonlyArray<Line>;
  /** Lines that break off here: from above at `column`, or from the node when `fromNode`. */
  readonly parked: ReadonlyArray<Line & { readonly fromNode: boolean }>;
  /** Broken-off lines that resume at this commit. */
  readonly resumed: ReadonlyArray<{ readonly color: number }>;
}

export interface GraphLayout {
  readonly rows: ReadonlyArray<GraphRow>;
  readonly state: GraphLayoutState;
  /** The widest row's column count. */
  readonly columns: number;
}

export function layoutGraph(
  commits: ReadonlyArray<GitGraphCommit>,
  prevState: GraphLayoutState = EMPTY_GRAPH_STATE,
  maxLanes = GIT_GRAPH_MAX_LANES,
): GraphLayout {
  const indexByHash = new Map(commits.map((commit, index) => [commit.hash, index]));
  const lanes: Array<Lane | null> = [...prevState.lanes];
  let parked: Lane[] = [...prevState.parked];
  let nextColor = prevState.nextColor;
  let columns = 0;
  const rows: GraphRow[] = [];

  const newColor = () => {
    const color = nextColor;
    nextColor = (nextColor + 1) % GIT_GRAPH_COLOR_COUNT;
    return color;
  };
  const distance = (target: string, row: number) => (indexByHash.get(target) ?? Infinity) - row;

  commits.forEach((commit, row) => {
    const incoming: Line[] = [];
    const outgoing: Line[] = [];
    const rowParked: Array<Line & { fromNode: boolean }> = [];
    const resumed = parked.filter((lane) => lane.target === commit.hash);
    if (resumed.length > 0) parked = parked.filter((lane) => lane.target !== commit.hash);

    const freeColumn = (reserved: ReadonlySet<number>): number | null => {
      for (let column = 0; column < maxLanes; column++) {
        if (!lanes[column] && !reserved.has(column)) return column;
      }
      return null;
    };
    // Frees a column by breaking off the line whose commit is furthest away, unless `candidate`
    // (a line not yet placed) is at least as far, so open lines stay whole.
    const evict = (reserved: ReadonlySet<number>, candidate?: Lane): number | null => {
      let victim: number | null = null;
      for (let column = 0; column < lanes.length; column++) {
        const lane = lanes[column];
        if (!lane || reserved.has(column)) continue;
        if (victim === null || distance(lane.target, row) >= distance(lanes[victim]!.target, row)) {
          victim = column;
        }
      }
      if (victim === null) return null;
      if (candidate && distance(candidate.target, row) >= distance(lanes[victim]!.target, row)) {
        return null;
      }
      const lane = lanes[victim]!;
      parked.push(lane);
      rowParked.push({ column: victim, color: lane.color, fromNode: false });
      lanes[victim] = null;
      return victim;
    };

    const arriving = lanes.flatMap((lane, column) =>
      lane?.target === commit.hash ? [column] : [],
    );
    let column: number;
    let color: number;
    if (arriving.length > 0) {
      column = arriving[0]!;
      color = lanes[column]!.color;
      for (const from of arriving) {
        incoming.push({ column: from, color: lanes[from]!.color });
        lanes[from] = null;
      }
    } else {
      const reserved = new Set<number>();
      column = freeColumn(reserved) ?? evict(reserved) ?? lanes.length;
      color = resumed[0]?.color ?? newColor();
    }

    const passing: Line[] = [];
    lanes.forEach((lane, laneColumn) => {
      if (lane && !rowParked.some((line) => line.column === laneColumn)) {
        passing.push({ column: laneColumn, color: lane.color });
      }
    });

    const [firstParent, ...otherParents] = commit.parents;
    if (firstParent !== undefined) {
      lanes[column] = { target: firstParent, color };
      outgoing.push({ column, color });
    }
    const reserved = new Set([column]);
    for (const parent of otherParents) {
      const existing = lanes.findIndex(
        (lane, laneColumn) => lane?.target === parent && laneColumn !== column,
      );
      if (existing >= 0) {
        outgoing.push({ column: existing, color: lanes[existing]!.color });
        continue;
      }
      const lane = { target: parent, color: newColor() };
      const target = freeColumn(reserved) ?? evict(reserved, lane);
      if (target === null) {
        parked.push(lane);
        rowParked.push({ column, color: lane.color, fromNode: true });
        continue;
      }
      lanes[target] = lane;
      reserved.add(target);
      outgoing.push({ column: target, color: lane.color });
    }

    // A line that broke off this row is no longer passing through it.
    const stillPassing = passing.filter(
      (line) =>
        !rowParked.some((parkedLine) => !parkedLine.fromNode && parkedLine.column === line.column),
    );
    while (lanes.length > 0 && lanes.at(-1) === null) lanes.pop();
    columns = Math.max(
      columns,
      column + 1,
      lanes.length,
      ...incoming.map((line) => line.column + 1),
      ...rowParked.map((line) => line.column + 1),
    );
    rows.push({
      column,
      color,
      passing: stillPassing,
      incoming,
      outgoing,
      parked: rowParked,
      resumed: resumed.map((lane) => ({ color: lane.color })),
    });
  });

  return { rows, state: { lanes, parked, nextColor }, columns };
}

/**
 * The commits still shown once `collapsed` merges fold away what they merged in. A commit stays
 * when some branch tip reaches it without taking a collapsed merge's second or later parent, so
 * history that another shown branch still uses stays. Commits must be a topo-ordered prefix.
 */
export function collapseMerges(
  commits: ReadonlyArray<GitGraphCommit>,
  collapsed: ReadonlySet<string>,
): GitGraphCommit[] {
  if (collapsed.size === 0) return [...commits];
  const byHash = new Map(commits.map((commit) => [commit.hash, commit]));
  const children = new Set(commits.flatMap((commit) => commit.parents));
  const visible = new Set<string>();
  const stack = commits.filter((commit) => !children.has(commit.hash)).map((tip) => tip.hash);
  while (stack.length > 0) {
    const hash = stack.pop()!;
    if (visible.has(hash)) continue;
    visible.add(hash);
    const commit = byHash.get(hash);
    if (!commit) continue;
    const followed = collapsed.has(hash) ? commit.parents.slice(0, 1) : commit.parents;
    for (const parent of followed) if (byHash.has(parent)) stack.push(parent);
  }
  return commits.flatMap((commit) => {
    if (!visible.has(commit.hash)) return [];
    if (!collapsed.has(commit.hash)) return [commit];
    // Keep a merged-in parent only when it stays shown anyway.
    const parents = commit.parents.filter((parent, index) => index === 0 || visible.has(parent));
    return [parents.length === commit.parents.length ? commit : { ...commit, parents }];
  });
}

export interface RefLabel {
  readonly kind: GitGraphRef["kind"];
  readonly name: string;
  /** Remotes whose tracking branch sits on the same commit, shown with the local branch. */
  readonly remotes: ReadonlyArray<string>;
  /** The other worktree a local branch is checked out in. */
  readonly worktreePath: string | null;
}

const REF_ORDER: Record<GitGraphRef["kind"], number> = { head: 0, branch: 1, remote: 2, tag: 3 };

export function refLabels(refs: ReadonlyArray<GitGraphRef>): RefLabel[] {
  const locals = new Map<
    string,
    { kind: GitGraphRef["kind"]; remotes: string[]; worktreePath: string | null }
  >();
  for (const ref of refs) {
    if (ref.kind === "head" || ref.kind === "branch")
      locals.set(ref.name, { kind: ref.kind, remotes: [], worktreePath: ref.worktreePath ?? null });
  }
  const labels: RefLabel[] = [];
  for (const ref of refs) {
    if (ref.kind === "remote") {
      const slash = ref.name.indexOf("/");
      const local = slash > 0 ? locals.get(ref.name.slice(slash + 1)) : undefined;
      if (local) {
        local.remotes.push(ref.name.slice(0, slash));
        continue;
      }
    }
    if (ref.kind === "head" || ref.kind === "branch") continue;
    labels.push({ kind: ref.kind, name: ref.name, remotes: [], worktreePath: null });
  }
  for (const [name, local] of locals)
    labels.push({
      kind: local.kind,
      name,
      remotes: local.remotes,
      worktreePath: local.worktreePath,
    });
  return labels.toSorted((left, right) => REF_ORDER[left.kind] - REF_ORDER[right.kind]);
}

/** The id of the row that stands for uncommitted changes; never a real object id. */
export const WORKING_CHANGES_HASH = "working-changes";

let lastWorkingChanges: GitGraphCommit | undefined;

/** The uncommitted-changes row as a commit on top of `headHash`, the same object for the same head. */
export function workingChangesCommit(headHash: string | null): GitGraphCommit {
  const parents = headHash === null ? [] : [headHash];
  if (lastWorkingChanges !== undefined && lastWorkingChanges.parents[0] === parents[0]) {
    return lastWorkingChanges;
  }
  lastWorkingChanges = {
    hash: WORKING_CHANGES_HASH,
    parents,
    refs: [],
    author: "",
    authorEmail: "",
    authoredAt: "",
    committer: "",
    committerEmail: "",
    committedAt: "",
    subject: "",
  };
  return lastWorkingChanges;
}

/** The checked-out commit among `commits`, which the current scope always lists first. */
export function headCommitHash(commits: ReadonlyArray<GitGraphCommit>): string | null {
  return commits.find((commit) => commit.refs.some((ref) => ref.kind === "head"))?.hash ?? null;
}

/** Whether `next`, requested with one commit of overlap, still starts where `previous` ended. */
export function continuesFrom(previous: GitGraphLogResult, next: GitGraphLogResult): boolean {
  const last = previous.commits.at(-1);
  return last !== undefined && next.commits[0]?.hash === last.hash;
}

/** The pages that still join up, each but the first without its overlapping commit. */
export function joinPages(
  first: GitGraphLogResult,
  later: ReadonlyArray<GitGraphLogResult>,
): GitGraphLogResult[] {
  const pages = [first];
  for (const page of later) {
    if (!continuesFrom(pages.at(-1)!, page)) break;
    pages.push(page);
  }
  return pages;
}

export function stepSelection(
  hashes: ReadonlyArray<string>,
  selected: string | null,
  delta: number,
): string | null {
  if (hashes.length === 0) return null;
  const index = selected === null ? -1 : hashes.indexOf(selected);
  if (index < 0) return hashes[delta < 0 ? hashes.length - 1 : 0] ?? null;
  return hashes[Math.min(hashes.length - 1, Math.max(0, index + delta))] ?? null;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const formatters = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();

function cachedFormatter<T extends Intl.NumberFormat | Intl.DateTimeFormat>(
  key: string,
  build: () => T,
): T {
  let formatter = formatters.get(key) as T | undefined;
  if (!formatter) {
    formatter = build();
    formatters.set(key, formatter);
  }
  return formatter;
}

/** "5m", "3h", "2d", then "12 Mar", or "Mar 2024" for an earlier year, in the user's locale. */
export function commitDateLabel(isoDate: string, nowMs: number, locale?: string): string {
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime())) return "";
  const elapsed = Math.max(0, nowMs - date.getTime());
  const unit = (name: "minute" | "hour" | "day", value: number) =>
    cachedFormatter(
      `unit:${locale}:${name}`,
      () => new Intl.NumberFormat(locale, { style: "unit", unit: name, unitDisplay: "narrow" }),
    ).format(value);
  if (elapsed < HOUR) return unit("minute", Math.max(1, Math.floor(elapsed / MINUTE)));
  if (elapsed < DAY) return unit("hour", Math.floor(elapsed / HOUR));
  if (elapsed < 7 * DAY) return unit("day", Math.floor(elapsed / DAY));
  const sameYear = date.getFullYear() === new Date(nowMs).getFullYear();
  return cachedFormatter(`date:${locale}:${sameYear}`, () =>
    sameYear
      ? new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" })
      : new Intl.DateTimeFormat(locale, { month: "short", year: "numeric" }),
  ).format(date);
}
