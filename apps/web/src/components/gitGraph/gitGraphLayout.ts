// Fork: lays the loaded history pages out as graph rows, caching per page so appending a page lays
// out only that page.
import type { GitGraphCommit, GitGraphLogResult } from "@t3tools/contracts";

import {
  collapseMerges,
  EMPTY_GRAPH_STATE,
  layoutGraph,
  type GraphLayout,
  type GraphLayoutState,
  type GraphRow,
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
}

// The last layout with collapsed merges, which lays out every loaded page at once.
let lastCollapsedLayout:
  | {
      readonly pages: ReadonlyArray<GitGraphLogResult>;
      readonly collapsed: ReadonlyArray<string>;
      readonly working: GitGraphCommit | null;
      readonly result: VisibleGraph;
    }
  | undefined;

/** `working` is the uncommitted-changes row, laid out above the history when there is one. */
export function layoutVisible(
  pages: ReadonlyArray<GitGraphLogResult>,
  collapsed: ReadonlyArray<string>,
  working: GitGraphCommit | null,
): VisibleGraph {
  if (collapsed.length === 0) return layoutPages(pages, working);
  const last = lastCollapsedLayout;
  if (
    last?.collapsed === collapsed &&
    last.working === working &&
    last.pages.length === pages.length &&
    last.pages.every((page, index) => page === pages[index])
  ) {
    return last.result;
  }
  const loaded = pages.flatMap((page, index) =>
    index === 0 ? page.commits : page.commits.slice(1),
  );
  const commits = collapseMerges(working ? [working, ...loaded] : loaded, new Set(collapsed));
  const layout = layoutGraph(commits);
  const result = {
    commits,
    rows: layout.rows,
    columns: Math.max(1, layout.columns),
    loadedCount: loaded.length,
  };
  lastCollapsedLayout = { pages, collapsed, working, result };
  return result;
}

const workingLayouts = new WeakMap<GitGraphCommit, GraphLayout>();

function layoutPages(
  pages: ReadonlyArray<GitGraphLogResult>,
  working: GitGraphCommit | null,
): VisibleGraph {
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
  return { commits, rows, columns, loadedCount: commits.length - (working ? 1 : 0) };
}
