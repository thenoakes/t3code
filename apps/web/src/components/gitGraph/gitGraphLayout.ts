// Fork: lays the loaded history pages out as graph rows, caching per page so appending a page lays
// out only that page.
import type { GitGraphCommit, GitGraphLogResult, GitGraphStash } from "@t3tools/contracts/gitGraph";

import {
  collapseMerges,
  EMPTY_GRAPH_STATE,
  insertStashes,
  layoutGraph,
  mergeFoldStates,
  type GraphLayout,
  type GraphLayoutState,
  type GraphRow,
  type MergeFoldState,
} from "./gitGraph.logic";

interface PageLayout {
  readonly prev: GraphLayoutState;
  readonly layout: GraphLayout;
}

// Laid out once per page and the open lines it continues from, so appending a page lays out
// only that page.
const pageLayouts = new WeakMap<GitGraphLogResult, PageLayout>();

export interface GraphItem {
  readonly commit: GitGraphCommit;
  readonly row: GraphRow;
}

// One item per laid-out row, so the list re-renders a row exactly when its layout changes.
const graphItems = new WeakMap<GraphRow, GraphItem>();

export function graphItem(commit: GitGraphCommit, row: GraphRow): GraphItem {
  let item = graphItems.get(row);
  if (item?.commit !== commit) {
    item = { commit, row };
    graphItems.set(row, item);
  }
  return item;
}

export interface VisibleGraph {
  readonly commits: ReadonlyArray<GitGraphCommit>;
  readonly rows: ReadonlyArray<GraphRow>;
  readonly columns: number;
  /** Commits loaded, counting those collapsed merges hide; the next page starts from here. */
  readonly loadedCount: number;
  /** Shown merges that fold or unfold, keyed by hash. */
  readonly mergeStates: ReadonlyMap<string, MergeFoldState>;
}

// The last layout with collapsed merges, which lays out every loaded page at once.
let lastCollapsedLayout:
  | {
      readonly pages: ReadonlyArray<GitGraphLogResult>;
      readonly collapsed: ReadonlyArray<string>;
      readonly working: GitGraphCommit | null;
      readonly stashKey: string;
      readonly result: VisibleGraph;
    }
  | undefined;

interface Stashes {
  readonly key: string;
  readonly byBase: ReadonlyMap<string, ReadonlyArray<GitGraphStash>>;
}

function stashesByBase(stashes: ReadonlyArray<GitGraphStash>): Stashes {
  const byBase = new Map<string, GitGraphStash[]>();
  for (const stash of stashes) byBase.set(stash.base, [...(byBase.get(stash.base) ?? []), stash]);
  return { key: stashes.map((stash) => stash.hash).join(), byBase };
}

/**
 * `working` is the uncommitted-changes row, laid out above the history when there is one;
 * `stashes` hang off their base commits once those are loaded.
 */
export function layoutVisible(
  pages: ReadonlyArray<GitGraphLogResult>,
  collapsed: ReadonlyArray<string>,
  working: GitGraphCommit | null,
  stashList: ReadonlyArray<GitGraphStash>,
): VisibleGraph {
  const stashes = stashesByBase(stashList);
  if (collapsed.length === 0) return layoutPages(pages, working, stashes);
  const last = lastCollapsedLayout;
  if (
    last?.collapsed === collapsed &&
    last.working === working &&
    last.stashKey === stashes.key &&
    last.pages.length === pages.length &&
    last.pages.every((page, index) => page === pages[index])
  ) {
    return last.result;
  }
  const loaded = pages.flatMap((page, index) =>
    index === 0 ? page.commits : page.commits.slice(1),
  );
  const all = working ? [working, ...loaded] : loaded;
  const collapsedSet = new Set(collapsed);
  const shown = collapseMerges(all, collapsedSet);
  // Only stashes whose base stays shown appear, so folding a merge hides those on what it hides.
  const commits = insertStashes(shown, stashes.byBase);
  const layout = layoutGraph(commits);
  const result = {
    commits,
    rows: layout.rows,
    columns: Math.max(1, layout.columns),
    loadedCount: loaded.length,
    mergeStates: mergeFoldStates(all, shown, collapsedSet),
  };
  lastCollapsedLayout = { pages, collapsed, working, stashKey: stashes.key, result };
  return result;
}

const NO_COLLAPSED: ReadonlySet<string> = new Set();

const workingLayouts = new WeakMap<GitGraphCommit, GraphLayout>();

// Each page with its stashes inserted, the same object while they stay the same, so its layout
// stays cached.
const stashedPages = new WeakMap<
  GitGraphLogResult,
  { readonly key: string; readonly page: GitGraphLogResult }
>();

function withStashes(page: GitGraphLogResult, first: boolean, stashes: Stashes) {
  const cached = stashedPages.get(page);
  if (cached?.key === stashes.key) return cached.page;
  // A later page's first commit is the one before's last, so its stashes go in there.
  const commits = insertStashes(page.commits, stashes.byBase, first ? 0 : 1);
  const stashed = commits === page.commits ? page : { ...page, commits };
  stashedPages.set(page, { key: stashes.key, page: stashed });
  return stashed;
}

function layoutPages(
  sourcePages: ReadonlyArray<GitGraphLogResult>,
  working: GitGraphCommit | null,
  stashes: Stashes,
): VisibleGraph {
  const pages = sourcePages.map((page, index) => withStashes(page, index === 0, stashes));
  const real = sourcePages.flatMap((page, index) =>
    index === 0 ? page.commits : page.commits.slice(1),
  );
  const commits: GitGraphCommit[] = [];
  const rows: GraphRow[] = [];
  let state = EMPTY_GRAPH_STATE;
  let columns = 1;
  if (working) {
    // Kept per row object, so the first page's cached layout still continues from the same state.
    let layout = workingLayouts.get(working);
    if (!layout) {
      layout = layoutGraph([working]);
      workingLayouts.set(working, layout);
    }
    commits.push(working);
    rows.push(...layout.rows);
    state = layout.state;
    columns = Math.max(columns, layout.columns);
  }
  pages.forEach((page, index) => {
    let cached = pageLayouts.get(page);
    if (cached?.prev !== state) {
      const own = index === 0 ? page.commits : page.commits.slice(1);
      cached = { prev: state, layout: layoutGraph(own, state) };
      pageLayouts.set(page, cached);
    }
    commits.push(...(index === 0 ? page.commits : page.commits.slice(1)));
    rows.push(...cached.layout.rows);
    state = cached.layout.state;
    columns = Math.max(columns, cached.layout.columns);
  });
  return {
    commits,
    rows,
    columns,
    loadedCount: real.length,
    // Stashes keep no commit shown that a fold would hide.
    mergeStates: mergeFoldStates(real, real, NO_COLLAPSED),
  };
}
