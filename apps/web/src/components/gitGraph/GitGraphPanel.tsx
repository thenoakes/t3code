// Fork: a Git history graph of the thread's checkout, as a right-panel tab.
import { LegendList, type LegendListRef } from "@legendapp/list/react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { revisionedQuery } from "@t3tools/client-runtime/state/revisionedQuery";
import { normalizeProjectPathForComparison } from "@t3tools/shared/path";
import { Link } from "@tanstack/react-router";
import { AsyncResult } from "effect/reactivity";
import {
  AuthSourceControlWriteScope,
  type EnvironmentId,
  type GitGraphCommit,
  type GitGraphLogResult,
  type GitGraphScope,
  type GitGraphWorkingChanges,
  type ReviewDiffPreviewInput,
  type ReviewDiffPreviewSourceKind,
  type ScopedThreadRef,
  type VcsStatusResult,
} from "@t3tools/contracts";
import type { TimestampFormat } from "@t3tools/contracts/settings";
import { part, plural, T, useGT, useMessages } from "gt-react";
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CloudDownloadIcon,
  CloudIcon,
  CopyIcon,
  FolderGit2Icon,
  LaptopIcon,
  SearchIcon,
  TagIcon,
  XIcon,
} from "lucide-react";
import {
  Fragment,
  memo,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { contextMenuSourceOf } from "~/contextMenuSource";
import { useDiffPanelStore } from "~/diffPanelStore";
import { useCopyToClipboard } from "~/hooks/useCopyToClipboard";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useClientSettings } from "~/hooks/useSettings";
import { useArchivedThreadSnapshots } from "~/lib/archivedThreadsState";
import { subscribeDocumentReturn } from "~/lib/documentActivity";
import { cn } from "~/lib/utils";
import { useRightPanelStore } from "~/rightPanelStore";
import { gitGraphEnvironment } from "~/state/gitGraph";
import { useQuietThreadShells } from "~/state/entities";
import { useEnvironmentQuery, useEnvironmentQuerySelector } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { reviewEnvironment } from "~/state/review";
import { useAtomCommand } from "~/state/use-atom-command";
import { vcsEnvironment } from "~/state/vcs";
import { buildThreadRouteParams } from "~/threadRoutes";
import { formatFullTimestamp } from "~/timestampFormat";
import { formatWorktreePathForDisplay } from "~/worktreeCleanup";

import { DiffStatLabel } from "../chat/DiffStatLabel";
import { Button } from "../ui/button";
import { toastManager } from "../ui/toast";
import { GitGraphCommitDiff } from "./GitGraphCommitDiff";
import { gitGraphFailureDetail, GitGraphPushDialog } from "./GitGraphPushDialog";
import { showGitGraphContextMenu, showGitGraphWorkingChangesMenu } from "./gitGraphContextMenu";
import { RefreshIcon } from "../ui/refresh-icon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import {
  collapseMerges,
  commitDateLabel,
  continuesFrom,
  EMPTY_GRAPH_STATE,
  GIT_GRAPH_COLOR_COUNT,
  headCommitHash,
  joinPages,
  layoutGraph,
  refLabels,
  stepSelection,
  WORKING_CHANGES_HASH,
  workingChangesCommit,
  type GraphLayout,
  type GraphLayoutState,
  type GraphRow,
  type RefLabel,
} from "./gitGraph.logic";
import {
  DEFAULT_GIT_GRAPH_VIEW,
  type GitGraphView,
  gitGraphScrollOffsets,
  gitGraphViewKey,
  useGitGraphViewStore,
} from "./gitGraphViewStore";

const PAGE_SIZE = 300;
// How far back stepping to a search hit loads history before giving up.
const SEARCH_MAX_PAGES = 40;
const SEARCH_DEBOUNCE_MS = 250;
const NO_HITS: ReadonlyArray<string> = [];
const ROW_HEIGHT = 24;
const LANE_WIDTH = 12;
const MID = ROW_HEIGHT / 2;
// Mid-tone hues that read on light and dark backgrounds.
const LANE_COLORS = [
  "#3b82f6",
  "#f97316",
  "#22c55e",
  "#a855f7",
  "#ec4899",
  "#14b8a6",
  "#eab308",
  "#ef4444",
] as const;

const laneColor = (color: number): string =>
  LANE_COLORS[color % GIT_GRAPH_COLOR_COUNT] ?? LANE_COLORS[0];
const laneX = (column: number) => column * LANE_WIDTH + LANE_WIDTH / 2;

interface PageLayout {
  readonly prev: GraphLayoutState;
  readonly layout: GraphLayout;
}

// Laid out once per page and the open lines it continues from, so appending a page lays out
// only that page.
const pageLayouts = new WeakMap<GitGraphLogResult, PageLayout>();

interface GraphItem {
  readonly commit: GitGraphCommit;
  readonly row: GraphRow;
}

// One item per laid-out row, so the list re-renders a row exactly when its layout changes.
const graphItems = new WeakMap<GraphRow, GraphItem>();

function graphItem(commit: GitGraphCommit, row: GraphRow): GraphItem {
  let item = graphItems.get(row);
  if (item?.commit !== commit) {
    item = { commit, row };
    graphItems.set(row, item);
  }
  return item;
}

interface VisibleGraph {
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
function layoutVisible(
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

export function GitGraphPanel(props: {
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
  readonly cwd: string;
}) {
  const { environmentId, threadRef, cwd } = props;
  const gt = useGT();
  const messages = useMessages();
  const viewKey = gitGraphViewKey(scopedThreadKey(threadRef), cwd);
  const view = useGitGraphViewStore((state) => state.byKey[viewKey]) ?? DEFAULT_GIT_GRAPH_VIEW;
  const updateView = (patch: Partial<GitGraphView>) =>
    useGitGraphViewStore.getState().update(viewKey, patch);
  const firstPage = useEnvironmentQuery(
    gitGraphEnvironment.log({
      environmentId,
      input: { cwd, scope: view.scope, skip: 0, limit: PAGE_SIZE },
    }),
    messages,
  );
  const loadPage = useAtomCommand(gitGraphEnvironment.logPage, { reportFailure: false });
  const runFetch = useAtomCommand(gitGraphEnvironment.fetch, { reportFailure: false });
  const [loadingMore, setLoadingMore] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [pushBranch, setPushBranch] = useState<string | null>(null);
  const listRef = useRef<LegendListRef | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  // A search hit whose row should scroll into view once its page has rendered.
  const pendingScrollRef = useRef<string | null>(null);
  const search = useEnvironmentQuery(
    view.searchQuery.trim() === ""
      ? null
      : gitGraphEnvironment.search({
          environmentId,
          input: { cwd, scope: view.scope, query: view.searchQuery.trim() },
        }),
    messages,
  );
  const hits = search.data?.hashes ?? NO_HITS;
  const hitSet = new Set(hits);

  const workingQuery = useEnvironmentQuery(
    gitGraphEnvironment.workingChanges({ environmentId, input: { cwd } }),
    messages,
  );
  const changes = workingQuery.data;
  const canWrite = useEnvironmentScope(environmentId, AuthSourceControlWriteScope);
  const runCommitChanges = useAtomCommand(gitGraphEnvironment.commitChanges, {
    reportFailure: false,
  });
  const runStashChanges = useAtomCommand(gitGraphEnvironment.stashChanges, {
    reportFailure: false,
  });
  const [changesAction, setChangesAction] = useState<WorkingChangesAction | null>(null);
  // The status stream sees edits from agents, terminals and other apps, but cannot tell staged
  // from unstaged, so a change there rereads the counts.
  const workingTreeKey = useEnvironmentQuerySelector(
    vcsEnvironment.status({ environmentId, input: { cwd } }),
    workingTreeStatusKey,
  );
  const refreshWorking = useEffectEvent(() => workingQuery.refresh());
  const seenWorkingTreeKey = useRef(workingTreeKey);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- rereads the staged and unstaged counts when the status stream reports the working tree changed
  useEffect(() => {
    if (seenWorkingTreeKey.current === workingTreeKey) return;
    const first = seenWorkingTreeKey.current === null;
    seenWorkingTreeKey.current = workingTreeKey;
    if (!first) refreshWorking();
  }, [workingTreeKey]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- staging in a terminal or editor changes no working-tree status, so reread on returning to the window
  useEffect(() => subscribeDocumentReturn(refreshWorking), []);

  const pages = firstPage.data ? joinPages(firstPage.data, view.laterPages) : [];
  const working =
    firstPage.data !== null && changes !== null && workingChangeCount(changes) > 0
      ? workingChangesCommit(headCommitHash(pages.flatMap((page) => page.commits)))
      : null;
  const graph = layoutVisible(pages, view.collapsedMerges, working);
  const hashes = graph.commits.map((commit) => commit.hash);
  const items = graph.rows.map((row, index) => graphItem(graph.commits[index]!, row));
  const nowMs = Date.parse(useNowMinute());
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const graphWidth = graph.columns * LANE_WIDTH;

  const refresh = () => {
    updateView({ laterPages: [] });
    firstPage.refresh();
    search.refresh();
    workingQuery.refresh();
  };
  const runChangesAction = async (action: WorkingChangesAction) => {
    if (changesAction !== null) return;
    setChangesAction(action);
    const threadId = threadRef.threadId;
    const result =
      action === "stash"
        ? await runStashChanges({ environmentId, input: { cwd, threadId } })
        : await runCommitChanges({
            environmentId,
            input: { cwd, threadId, scope: action === "commit-staged" ? "staged" : "all" },
          });
    setChangesAction(null);
    if (result._tag === "Success") {
      const subject = result.value.subject;
      toastManager.add({
        type: "success",
        title: action === "stash" ? gt`Stashed changes` : gt`Committed changes`,
        description: subject,
      });
      if (view.selectedHash === WORKING_CHANGES_HASH) updateView({ selectedHash: null });
      return refresh();
    }
    workingQuery.refresh();
    const detail = gitGraphFailureDetail(result, messages);
    if (detail !== null) {
      toastManager.add({
        type: "error",
        title: action === "stash" ? gt`Could not stash` : gt`Could not commit`,
        description: detail,
      });
    }
  };
  const fetchRemotes = async () => {
    if (fetching) return;
    setFetching(true);
    const result = await runFetch({ environmentId, input: { cwd } });
    setFetching(false);
    if (result._tag === "Success") return refresh();
    const detail = gitGraphFailureDetail(result, messages);
    if (detail !== null) {
      toastManager.add({ type: "error", title: gt`Could not fetch`, description: detail });
    }
  };
  const setScope = (scope: GitGraphScope) => {
    if (scope === view.scope) return;
    gitGraphScrollOffsets.delete(viewKey);
    updateView({
      scope,
      selectedHash: null,
      compareHash: null,
      laterPages: [],
      collapsedMerges: [],
    });
  };
  const loadMore = () => {
    const last = pages.at(-1);
    if (loadingMore || !last?.hasMore) return;
    setLoadingMore(true);
    void loadPage({
      environmentId,
      input: { cwd, scope: view.scope, skip: graph.loadedCount - 1, limit: PAGE_SIZE },
    }).then((result) => {
      setLoadingMore(false);
      if (result._tag !== "Success") return;
      // History moved under the loaded pages, so start again from the top.
      if (!continuesFrom(last, result.value)) return refresh();
      updateView({ laterPages: [...pages.slice(1), result.value] });
    });
  };
  const select = (hash: string | null) => {
    updateView({ selectedHash: hash, compareHash: null });
    const index = hash === null ? -1 : hashes.indexOf(hash);
    if (index >= 0) void listRef.current?.scrollIndexIntoView({ index, animated: false });
  };
  // Selects a search hit, loading history until it is there and unfolding merges that hide it.
  const reveal = async (hash: string) => {
    if (hashes.includes(hash)) return select(hash);
    if (revealing) return;
    const loaded = [...pages];
    const loadedHashes = new Set(loaded.flatMap((page) => page.commits.map((c) => c.hash)));
    setRevealing(true);
    while (!loadedHashes.has(hash) && loaded.length < SEARCH_MAX_PAGES) {
      const last = loaded.at(-1);
      if (!last?.hasMore) break;
      const skip =
        loaded.reduce((sum, page, index) => sum + page.commits.length - (index > 0 ? 1 : 0), 0) - 1;
      const result = await loadPage({
        environmentId,
        input: { cwd, scope: view.scope, skip, limit: PAGE_SIZE },
      });
      if (result._tag !== "Success") break;
      if (!continuesFrom(last, result.value)) {
        setRevealing(false);
        return refresh();
      }
      loaded.push(result.value);
      for (const commit of result.value.commits) loadedHashes.add(commit.hash);
    }
    setRevealing(false);
    if (!loadedHashes.has(hash)) {
      toastManager.add({ type: "info", title: gt`That commit is too far back to show` });
      return;
    }
    const hidden = !layoutVisible(loaded, view.collapsedMerges, working).commits.some(
      (commit) => commit.hash === hash,
    );
    pendingScrollRef.current = hash;
    updateView({
      laterPages: loaded.slice(1),
      selectedHash: hash,
      compareHash: null,
      ...(hidden ? { collapsedMerges: [] } : {}),
    });
  };
  const stepHit = (direction: 1 | -1) => {
    if (hits.length === 0) return;
    const current = view.selectedHash === null ? -1 : hits.indexOf(view.selectedHash);
    const next =
      current < 0
        ? direction === 1
          ? 0
          : hits.length - 1
        : (current + direction + hits.length) % hits.length;
    void reveal(hits[next]!);
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the virtual list to a revealed hit once its row exists
  useEffect(() => {
    const hash = pendingScrollRef.current;
    const index = hash === null ? -1 : hashes.indexOf(hash);
    if (index < 0) return;
    pendingScrollRef.current = null;
    void listRef.current?.scrollIndexIntoView({ index, animated: false });
  });
  const compare = (hash: string) => {
    if (
      view.selectedHash === null ||
      view.selectedHash === hash ||
      view.selectedHash === WORKING_CHANGES_HASH ||
      hash === WORKING_CHANGES_HASH
    ) {
      return select(hash);
    }
    updateView({ compareHash: view.compareHash === hash ? null : hash });
  };
  // Lists put newer commits first, so the lower row is the side compared from.
  const range =
    view.selectedHash !== null && view.compareHash !== null
      ? hashes.indexOf(view.selectedHash) > hashes.indexOf(view.compareHash)
        ? { from: view.selectedHash, to: view.compareHash }
        : { from: view.compareHash, to: view.selectedHash }
      : null;
  const openRangeDiff = (from: string, to: string) => {
    useDiffPanelStore.getState().selectCommit(threadRef, to, null, from);
    useRightPanelStore.getState().open(threadRef, "diff");
  };
  const setMergeCollapsed = (hash: string, collapse: boolean) => {
    const others = view.collapsedMerges.filter((entry) => entry !== hash);
    updateView({ collapsedMerges: collapse ? [...others, hash] : others });
  };
  const toggleMerge = (hash: string) =>
    setMergeCollapsed(hash, !view.collapsedMerges.includes(hash));
  const openDiff = (hash: string) => {
    if (hash === WORKING_CHANGES_HASH)
      useDiffPanelStore.getState().selectGitScope(threadRef, "unstaged");
    else useDiffPanelStore.getState().selectCommit(threadRef, hash, null);
    useRightPanelStore.getState().open(threadRef, "diff");
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "f" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      searchInputRef.current?.focus();
      searchInputRef.current?.select();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      select(stepSelection(hashes, view.selectedHash, event.key === "ArrowDown" ? 1 : -1));
    } else if ((event.key === "ArrowLeft" || event.key === "ArrowRight") && view.selectedHash) {
      // Like a tree: left folds the selected merge, right unfolds it.
      const selected = graph.commits.find((commit) => commit.hash === view.selectedHash);
      const collapse = event.key === "ArrowLeft";
      if (selected && (selected.parents.length > 1 || !collapse)) {
        if (collapse || view.collapsedMerges.includes(selected.hash)) {
          event.preventDefault();
          setMergeCollapsed(selected.hash, collapse);
        }
      }
    } else if (event.key === "Enter" && view.selectedHash) {
      event.preventDefault();
      if (range) openRangeDiff(range.from, range.to);
      else openDiff(view.selectedHash);
    } else if (event.key === "Escape" && view.selectedHash) {
      event.preventDefault();
      event.stopPropagation();
      select(null);
    }
  };

  return (
    <div
      ref={containerRef}
      className="@container/git-graph flex h-full min-w-0 flex-col bg-background"
    >
      <div
        className="flex h-10 min-h-10 shrink-0 items-center justify-between gap-2 border-b border-border/60 px-2"
        data-surface-subheader
      >
        <ToggleGroup
          aria-label={gt`History scope`}
          value={[view.scope]}
          onValueChange={(next) => {
            const scope = next[0];
            if (scope === "current" || scope === "all") setScope(scope);
          }}
        >
          <Toggle value="current">
            <T>Current</T>
          </Toggle>
          <Toggle value="all">
            <T>All</T>
          </Toggle>
        </ToggleGroup>
        <GitGraphSearchBox
          key={viewKey}
          inputRef={searchInputRef}
          query={view.searchQuery}
          hitCount={hits.length}
          truncated={search.data?.truncated === true}
          current={view.selectedHash === null ? -1 : hits.indexOf(view.selectedHash)}
          pending={search.isPending || revealing}
          error={search.error}
          onQueryChange={(searchQuery) => updateView({ searchQuery })}
          onStep={stepHit}
        />
        <div className="flex shrink-0 items-center">
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={gt`Fetch all remotes`}
                disabled={fetching}
                onClick={() => void fetchRemotes()}
              />
            }
            label={gt`Fetch all remotes`}
          >
            {fetching ? <Spinner size="sm" tone="muted" /> : <CloudDownloadIcon />}
          </SharedTooltipTrigger>
          <SharedTooltipTrigger
            render={
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={gt`Refresh history`}
                onClick={refresh}
              />
            }
            label={gt`Refresh history`}
          >
            <RefreshIcon size="sm" refreshing={firstPage.isPending} />
          </SharedTooltipTrigger>
        </div>
      </div>
      <div
        role="listbox"
        aria-label={gt`Commits`}
        aria-multiselectable
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="min-h-0 flex-1 outline-none"
      >
        {firstPage.data === null ? (
          <div className="flex h-full items-center justify-center p-4 text-center text-muted-foreground text-sm">
            {firstPage.error ?? <Spinner size="md" tone="muted" />}
          </div>
        ) : graph.commits.length === 0 ? (
          <div className="flex h-full items-center justify-center p-4 text-muted-foreground text-sm">
            <T>No commits yet</T>
          </div>
        ) : (
          <LegendList<GraphItem>
            key={view.scope}
            ref={listRef}
            data={items}
            keyExtractor={(item) => item.commit.hash}
            // Rows re-render when any of what they show besides their own item changes.
            extraData={`${view.selectedHash}|${view.compareHash}|${view.collapsedMerges.join()}|${graphWidth}|${nowMs}|${timestampFormat}|${environmentId}|${search.dataUpdatedAt}|${workingChangesKey(changes)}|${changesAction}|${canWrite}`}
            estimatedItemSize={ROW_HEIGHT}
            getFixedItemSize={() => ROW_HEIGHT}
            drawDistance={ROW_HEIGHT * 20}
            initialScrollOffset={gitGraphScrollOffsets.get(viewKey) ?? 0}
            onScroll={(event) =>
              gitGraphScrollOffsets.set(viewKey, event.nativeEvent.contentOffset.y)
            }
            onEndReached={loadMore}
            onEndReachedThreshold={1}
            className="h-full overflow-x-hidden overscroll-y-contain"
            renderItem={({ item }) =>
              item.commit.hash === WORKING_CHANGES_HASH && changes !== null ? (
                <GitGraphWorkingChangesRow
                  changes={changes}
                  row={item.row}
                  graphWidth={graphWidth}
                  selected={view.selectedHash === WORKING_CHANGES_HASH}
                  pending={changesAction}
                  canWrite={canWrite}
                  onSelect={select}
                  onOpen={openDiff}
                  onAction={(action) => void runChangesAction(action)}
                />
              ) : (
                <GitGraphRow
                  environmentId={environmentId}
                  commit={item.commit}
                  row={item.row}
                  graphWidth={graphWidth}
                  selected={
                    item.commit.hash === view.selectedHash || item.commit.hash === view.compareHash
                  }
                  nowMs={nowMs}
                  timestampFormat={timestampFormat}
                  mergeState={
                    view.collapsedMerges.includes(item.commit.hash)
                      ? "collapsed"
                      : item.commit.parents.length > 1
                        ? "expanded"
                        : null
                  }
                  onToggleMerge={toggleMerge}
                  highlight={hitSet.has(item.commit.hash) ? view.searchQuery.trim() : null}
                  onSelect={select}
                  onCompare={compare}
                  onOpen={openDiff}
                  onPush={setPushBranch}
                />
              )
            }
            ListFooterComponent={
              loadingMore ? (
                <div className="flex h-8 items-center justify-center">
                  <Spinner size="sm" tone="muted" />
                </div>
              ) : null
            }
          />
        )}
      </div>
      {range ? (
        <DetailsPane containerRef={containerRef}>
          <GitGraphRangeDetails
            key={`${range.from}..${range.to}`}
            environmentId={environmentId}
            cwd={cwd}
            from={graph.commits.find((commit) => commit.hash === range.from) ?? range.from}
            to={graph.commits.find((commit) => commit.hash === range.to) ?? range.to}
            onOpen={() => openRangeDiff(range.from, range.to)}
            onClose={() => select(view.selectedHash)}
          />
        </DetailsPane>
      ) : view.selectedHash === WORKING_CHANGES_HASH ? (
        working !== null && changes !== null ? (
          <DetailsPane containerRef={containerRef}>
            <GitGraphWorkingChangesDetails
              environmentId={environmentId}
              cwd={cwd}
              changes={changes}
              // Each reread of the counts (refresh, window focus, status change) rereads the diff.
              statusDetail={`${workingTreeKey}|${workingQuery.dataUpdatedAt}`}
              onOpen={() => openDiff(WORKING_CHANGES_HASH)}
              onClose={() => select(null)}
            />
          </DetailsPane>
        ) : null
      ) : view.selectedHash ? (
        <DetailsPane containerRef={containerRef}>
          <GitGraphDetails
            key={view.selectedHash}
            environmentId={environmentId}
            cwd={cwd}
            hash={view.selectedHash}
            onJump={select}
            onClose={() => select(null)}
          />
        </DetailsPane>
      ) : null}
      {pushBranch === null ? null : (
        <GitGraphPushDialog
          environmentId={environmentId}
          cwd={cwd}
          branch={pushBranch}
          onClose={() => setPushBranch(null)}
          onPushed={(target) => {
            setPushBranch(null);
            toastManager.add({
              type: "success",
              title: gt`Pushed ${{ branch: pushBranch }} to ${{ target }}`,
            });
            refresh();
          }}
        />
      )}
    </div>
  );
}

type WorkingChangesAction = "commit-staged" | "commit-all" | "stash";

const workingChangeCount = (changes: GitGraphWorkingChanges) =>
  changes.staged + changes.unstaged + changes.untracked;

const workingChangesKey = (changes: GitGraphWorkingChanges | null) =>
  changes === null ? "" : `${changes.staged}:${changes.unstaged}:${changes.untracked}`;

function workingTreeStatusKey(
  result: AsyncResult.AsyncResult<VcsStatusResult, unknown>,
): string | null {
  const status = AsyncResult.getOrElse(result, () => null);
  if (status === null) return null;
  const tree = status.workingTree;
  return `${status.refName}|${tree.filesDigest ?? ""}|${tree.fileCount ?? tree.files.length}|${tree.insertions}|${tree.deletions}`;
}

/** Uncommitted changes as a row above the checked-out commit, with staged and unstaged counts. */
const GitGraphWorkingChangesRow = memo(function GitGraphWorkingChangesRow(props: {
  readonly changes: GitGraphWorkingChanges;
  readonly row: GraphRow;
  readonly graphWidth: number;
  readonly selected: boolean;
  readonly pending: WorkingChangesAction | null;
  readonly canWrite: boolean;
  readonly onSelect: (hash: string) => void;
  readonly onOpen: (hash: string) => void;
  readonly onAction: (action: WorkingChangesAction) => void;
}) {
  const { changes, pending } = props;
  const gt = useGT();
  return (
    <div
      role="option"
      aria-selected={props.selected}
      className={cn(
        "group/row flex cursor-default items-center gap-2 ps-1.5 pe-2 text-xs",
        props.selected ? "bg-accent text-accent-foreground" : "hover:bg-accent/50",
      )}
      style={{ height: ROW_HEIGHT }}
      onClick={() => props.onSelect(WORKING_CHANGES_HASH)}
      onDoubleClick={() => props.onOpen(WORKING_CHANGES_HASH)}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        props.onSelect(WORKING_CHANGES_HASH);
        if (!props.canWrite || pending !== null) return;
        void showGitGraphWorkingChangesMenu({
          changes,
          position: { x: event.clientX, y: event.clientY },
          source: contextMenuSourceOf(event),
          onAction: props.onAction,
        });
      }}
    >
      <GraphCell
        row={props.row}
        width={props.graphWidth}
        mergeState={null}
        uncommitted
        onToggleMerge={() => {}}
      />
      {/* Holds the copy button's place, so the label lines up with commit subjects. */}
      <span aria-hidden className="size-4 shrink-0" />
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        <span className="truncate text-muted-foreground italic">
          {pending === "stash"
            ? gt`Stashing…`
            : pending !== null
              ? gt`Committing…`
              : gt`Uncommitted changes`}
        </span>
        {pending !== null ? <Spinner size="xs" tone="muted" /> : null}
        <WorkingChangesChips changes={changes} />
      </span>
    </div>
  );
});

/** Staged and unstaged file counts, as chips. */
function WorkingChangesChips(props: { readonly changes: GitGraphWorkingChanges }) {
  const { changes } = props;
  const gt = useGT();
  const unstaged = changes.unstaged + changes.untracked;
  return (
    <>
      {changes.staged > 0 ? (
        <SharedTooltipTrigger
          render={
            <span className="flex shrink-0 items-center gap-1 rounded border border-success/40 bg-success/10 px-1 py-px text-3xs text-foreground leading-tight tabular-nums" />
          }
          label={gt`Files staged for the next commit`}
        >
          <CircleCheckIcon aria-hidden className="size-2.5 text-success" />
          {gt`${{ count: changes.staged }} staged`}
        </SharedTooltipTrigger>
      ) : null}
      {unstaged > 0 ? (
        <SharedTooltipTrigger
          render={
            <span className="flex shrink-0 items-center gap-1 rounded border border-warning/40 bg-warning/10 px-1 py-px text-3xs text-foreground leading-tight tabular-nums" />
          }
          label={
            changes.untracked > 0
              ? gt`${{ changed: changes.unstaged }} changed and ${{ untracked: changes.untracked }} untracked files not staged`
              : gt`Changed files not staged`
          }
        >
          <CircleDashedIcon aria-hidden className="size-2.5 text-warning" />
          {gt`${{ count: unstaged }} unstaged`}
        </SharedTooltipTrigger>
      ) : null}
    </>
  );
}

/** Finds commits by message; Enter and Shift+Enter step through them in the graph. */
function GitGraphSearchBox({
  inputRef,
  ...props
}: {
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly query: string;
  readonly hitCount: number;
  readonly truncated: boolean;
  /** The selected commit's place among the hits, or -1. */
  readonly current: number;
  readonly pending: boolean;
  readonly error: string | null;
  readonly onQueryChange: (query: string) => void;
  readonly onStep: (direction: 1 | -1) => void;
}) {
  const gt = useGT();
  const [text, setText] = useState(props.query);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const commit = (value: string) => {
    clearTimeout(timerRef.current);
    props.onQueryChange(value);
  };
  const searching = text.trim() !== "";
  const pending = props.pending || text.trim() !== props.query.trim();
  const count = props.truncated ? `${props.hitCount}+` : String(props.hitCount);
  return (
    <div className="flex h-7 min-w-0 max-w-64 flex-1 items-center gap-1 rounded-md border border-input bg-background ps-2 pe-0.5 text-xs focus-within:border-ring">
      <SearchIcon aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <input
        ref={inputRef}
        type="search"
        value={text}
        placeholder={gt`Search messages`}
        aria-label={gt`Search commit messages`}
        className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
        onChange={(event) => {
          const value = event.target.value;
          setText(value);
          clearTimeout(timerRef.current);
          timerRef.current = setTimeout(() => props.onQueryChange(value), SEARCH_DEBOUNCE_MS);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            // A changed query searches first; the next Enter steps through its hits.
            if (text === props.query) props.onStep(event.shiftKey ? -1 : 1);
            else commit(text);
          } else if (event.key === "Escape" && searching) {
            event.preventDefault();
            event.stopPropagation();
            setText("");
            commit("");
          }
        }}
      />
      {searching ? (
        <>
          {props.error && !pending ? (
            <SharedTooltipTrigger
              render={<span className="shrink-0 text-destructive-foreground" />}
              label={props.error}
            >
              {gt`Error`}
            </SharedTooltipTrigger>
          ) : (
            <span className="shrink-0 text-muted-foreground tabular-nums">
              {pending ? (
                <Spinner size="xs" tone="muted" />
              ) : props.current >= 0 ? (
                `${props.current + 1}/${count}`
              ) : (
                count
              )}
            </span>
          )}
          <Button
            type="button"
            size="icon-micro"
            variant="ghost"
            aria-label={gt`Previous match`}
            disabled={props.hitCount === 0}
            onClick={() => props.onStep(-1)}
          >
            <ChevronUpIcon />
          </Button>
          <Button
            type="button"
            size="icon-micro"
            variant="ghost"
            aria-label={gt`Next match`}
            disabled={props.hitCount === 0}
            onClick={() => props.onStep(1)}
          >
            <ChevronDownIcon />
          </Button>
          <Button
            type="button"
            size="icon-micro"
            variant="ghost"
            aria-label={gt`Clear search`}
            onClick={() => {
              setText("");
              commit("");
            }}
          >
            <XIcon />
          </Button>
        </>
      ) : null}
    </div>
  );
}

/** The subject with each case-insensitive occurrence of `query` marked. */
function HighlightedSubject(props: { readonly subject: string; readonly query: string | null }) {
  const { subject, query } = props;
  if (!query) return <span className="truncate">{subject}</span>;
  const lower = subject.toLowerCase();
  const needle = query.toLowerCase();
  const parts: ReactNode[] = [];
  let from = 0;
  for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, from)) {
    if (at > from) parts.push(subject.slice(from, at));
    parts.push(
      <mark key={at} className="rounded-xs bg-warning/40 text-foreground">
        {subject.slice(at, at + needle.length)}
      </mark>,
    );
    from = at + needle.length;
  }
  parts.push(subject.slice(from));
  return <span className="truncate">{parts}</span>;
}

const GitGraphRow = memo(function GitGraphRow(props: {
  readonly environmentId: EnvironmentId;
  readonly commit: GitGraphCommit;
  readonly row: GraphRow;
  readonly graphWidth: number;
  readonly selected: boolean;
  readonly nowMs: number;
  readonly timestampFormat: TimestampFormat;
  readonly mergeState: "expanded" | "collapsed" | null;
  /** The search query when this commit is a hit. */
  readonly highlight: string | null;
  readonly onToggleMerge: (hash: string) => void;
  readonly onSelect: (hash: string) => void;
  readonly onCompare: (hash: string) => void;
  readonly onOpen: (hash: string) => void;
  readonly onPush: (branch: string) => void;
}) {
  const { commit, row, selected } = props;
  const gt = useGT();
  const { copyToClipboard, isCopied } = useCopyToClipboard();
  return (
    <div
      role="option"
      aria-selected={selected}
      className={cn(
        "group/row flex cursor-default items-center gap-2 ps-1.5 pe-2 text-xs",
        selected
          ? "bg-accent text-accent-foreground"
          : props.highlight !== null
            ? "bg-warning/10 hover:bg-warning/20"
            : "hover:bg-accent/50",
      )}
      style={{ height: ROW_HEIGHT }}
      onClick={(event) =>
        event.metaKey || event.ctrlKey ? props.onCompare(commit.hash) : props.onSelect(commit.hash)
      }
      onDoubleClick={() => props.onOpen(commit.hash)}
      onContextMenu={(event) => openContextMenu(event, commit, null, props.onSelect, props.onPush)}
    >
      <GraphCell
        row={row}
        width={props.graphWidth}
        mergeState={props.mergeState}
        onToggleMerge={() => props.onToggleMerge(commit.hash)}
      />
      {/* Shown on hover or selection, so 300 rows of copy buttons don't crowd the list. */}
      <span
        className={cn(
          "flex shrink-0 opacity-0 focus-within:opacity-100 group-hover/row:opacity-100",
          (selected || isCopied) && "opacity-100",
        )}
      >
        <Button
          type="button"
          size="icon-tiny"
          variant="ghost-muted"
          aria-label={gt`Copy commit hash`}
          onClick={(event) => {
            event.stopPropagation();
            copyToClipboard(commit.hash, undefined);
          }}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          {isCopied ? <CheckIcon /> : <CopyIcon />}
        </Button>
      </span>
      <span className="flex min-w-0 flex-1 items-center gap-1.5">
        <RefLabels
          environmentId={props.environmentId}
          commit={commit}
          color={row.color}
          onSelect={props.onSelect}
          onPush={props.onPush}
        />
        <HighlightedSubject subject={commit.subject} query={props.highlight} />
      </span>
      <SharedTooltipTrigger
        render={<span className="w-12 shrink-0 text-right text-muted-foreground tabular-nums" />}
        label={<CommitTimesCard commit={commit} timestampFormat={props.timestampFormat} />}
        side="left"
      >
        {commitDateLabel(commit.authoredAt, props.nowMs)}
      </SharedTooltipTrigger>
    </div>
  );
});

function openContextMenu(
  event: MouseEvent,
  commit: GitGraphCommit,
  ref: RefLabel | null,
  onSelect: (hash: string) => void,
  onPush: (branch: string) => void,
) {
  event.preventDefault();
  event.stopPropagation();
  onSelect(commit.hash);
  void showGitGraphContextMenu({
    commit,
    ref,
    position: { x: event.clientX, y: event.clientY },
    source: contextMenuSourceOf(event),
    onPush,
  });
}

/** Who wrote and who committed a commit, with exact times, for the row's date column. */
function CommitTimesCard(props: {
  readonly commit: GitGraphCommit;
  readonly timestampFormat: TimestampFormat;
}) {
  const { commit, timestampFormat } = props;
  const gt = useGT();
  const people = [
    {
      role: gt`Authored`,
      name: commit.author,
      email: commit.authorEmail,
      at: commit.authoredAt,
    },
    {
      role: gt`Committed`,
      name: commit.committer,
      email: commit.committerEmail,
      at: commit.committedAt,
    },
  ];
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 py-0.5 text-xs">
      {people.map((person) => (
        <Fragment key={person.role}>
          <span className="text-muted-foreground">{person.role}</span>
          <span className="flex flex-col">
            <span>
              {person.name} <span className="text-muted-foreground">{person.email}</span>
            </span>
            <span className="text-muted-foreground tabular-nums">
              {formatFullTimestamp(person.at, timestampFormat)}
            </span>
          </span>
        </Fragment>
      ))}
    </div>
  );
}

function GraphCell(props: {
  readonly row: GraphRow;
  readonly width: number;
  readonly mergeState: "expanded" | "collapsed" | null;
  /** Draws the uncommitted-changes row: a hollow node and a dashed line down to HEAD. */
  readonly uncommitted?: boolean;
  readonly onToggleMerge: () => void;
}) {
  const { row, mergeState } = props;
  const gt = useGT();
  const color = laneColor(row.color);
  const nodeX = laneX(row.column);
  const resumed = row.resumed[0];
  const curve = (x1: number, y1: number, x2: number, y2: number) =>
    x1 === x2
      ? `M ${x1} ${y1} L ${x2} ${y2}`
      : `M ${x1} ${y1} C ${x1} ${(y1 + y2) / 2} ${x2} ${(y1 + y2) / 2} ${x2} ${y2}`;
  return (
    <span className="relative shrink-0" style={{ width: props.width, height: ROW_HEIGHT }}>
      <svg
        aria-hidden="true"
        width={props.width}
        height={ROW_HEIGHT}
        className="overflow-visible"
        fill="none"
        strokeWidth={1.5}
        strokeLinecap="round"
      >
        {row.passing.map((line) => (
          <path
            key={`p${line.column}`}
            d={curve(laneX(line.column), 0, laneX(line.column), ROW_HEIGHT)}
            stroke={laneColor(line.color)}
          />
        ))}
        {row.incoming.map((line) => (
          <path
            key={`i${line.column}`}
            d={curve(laneX(line.column), 0, nodeX, MID)}
            stroke={laneColor(line.color)}
          />
        ))}
        {row.outgoing.map((line) => (
          <path
            key={`o${line.column}`}
            d={curve(nodeX, MID, laneX(line.column), ROW_HEIGHT)}
            stroke={laneColor(line.color)}
            strokeDasharray={props.uncommitted ? "2 2.5" : undefined}
          />
        ))}
        {row.parked.map((line) => {
          const x = line.fromNode ? nodeX + LANE_WIDTH / 2 : laneX(line.column);
          const y = line.fromNode ? ROW_HEIGHT - 4 : MID - 3;
          return (
            <g
              key={`k${line.fromNode ? "n" : ""}${line.column}:${line.color}`}
              stroke={laneColor(line.color)}
            >
              <path d={line.fromNode ? curve(nodeX, MID, x, y) : curve(x, 0, x, y)} />
              <path d={`M ${x - 2.5} ${y} L ${x + 2.5} ${y}`} />
            </g>
          );
        })}
        {resumed ? (
          // Lines that resume here all join the node, so one marker stands for them.
          <g stroke={laneColor(resumed.color)}>
            <path d={`M ${nodeX - 2.5} 3 L ${nodeX + 2.5} 3`} />
            <path d={curve(nodeX, 3, nodeX, MID)} />
          </g>
        ) : null}
        {mergeState === null ? (
          <circle
            cx={nodeX}
            cy={MID}
            r={3.5}
            fill={props.uncommitted ? "var(--background)" : color}
            stroke={color}
          />
        ) : null}
      </svg>
      {mergeState === null ? null : (
        // Out of the tab order: the list's arrow keys fold and unfold the selected merge.
        <button
          type="button"
          tabIndex={-1}
          aria-label={mergeState === "collapsed" ? gt`Expand merge` : gt`Collapse merge`}
          aria-expanded={mergeState === "expanded"}
          className="absolute flex size-3 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border bg-background hover:bg-accent"
          style={{ left: nodeX, top: MID, borderColor: color, borderWidth: 1.5, color }}
          onClick={(event) => {
            event.stopPropagation();
            props.onToggleMerge();
          }}
          onDoubleClick={(event) => event.stopPropagation()}
        >
          {mergeState === "collapsed" ? (
            <ChevronRightIcon aria-hidden className="size-2.5" strokeWidth={3} />
          ) : (
            <ChevronDownIcon aria-hidden className="size-2.5" strokeWidth={3} />
          )}
        </button>
      )}
    </span>
  );
}

// Labels take their commit's lane colour; icons say what kind of ref each is.
function RefLabels(props: {
  readonly environmentId: EnvironmentId;
  readonly commit: GitGraphCommit;
  readonly color: number;
  readonly onSelect: (hash: string) => void;
  readonly onPush: (branch: string) => void;
}) {
  const gt = useGT();
  if (props.commit.refs.length === 0) return null;
  const color = laneColor(props.color);
  return refLabels(props.commit.refs).map((label) => {
    const local = label.kind === "head" || label.kind === "branch";
    const detached = label.kind === "head" && label.name === "HEAD";
    return (
      <SharedTooltipTrigger
        key={`${label.kind}:${label.name}`}
        render={
          <span
            className="flex max-w-40 shrink-0 items-center gap-1 rounded border px-1 py-px text-3xs text-foreground leading-tight"
            style={{
              borderColor: `color-mix(in srgb, ${color} 55%, transparent)`,
              backgroundColor: `color-mix(in srgb, ${color} 15%, transparent)`,
            }}
            onContextMenu={(event) =>
              openContextMenu(
                event,
                props.commit,
                detached ? null : label,
                props.onSelect,
                props.onPush,
              )
            }
          />
        }
        label={<RefLabelCard environmentId={props.environmentId} label={label} color={color} />}
        side="bottom"
        align="start"
      >
        {label.kind === "head" && !detached ? (
          <span
            role="img"
            aria-label={gt`Checked out`}
            className="size-1.5 shrink-0 rounded-full"
            style={{ backgroundColor: color }}
          />
        ) : null}
        {label.worktreePath !== null ? (
          <span
            role="img"
            aria-label={gt`Checked out in another worktree`}
            className="size-1.5 shrink-0 rounded-full border"
            style={{ borderColor: color }}
          />
        ) : null}
        <span className={cn("truncate", label.kind === "head" && "font-semibold")}>
          {label.name}
        </span>
        {local && !detached ? (
          <LaptopIcon aria-label={gt`Local branch`} className="size-2.5 shrink-0" />
        ) : null}
        {label.kind === "remote" || label.remotes.length > 0 ? (
          <CloudIcon aria-label={gt`Remote branch`} className="size-2.5 shrink-0" />
        ) : null}
        {label.kind === "tag" ? (
          <TagIcon aria-label={gt`Tag`} className="size-2.5 shrink-0" />
        ) : null}
      </SharedTooltipTrigger>
    );
  });
}

/** What a ref label stands for, in full: its kind and the remote branches on the same commit. */
function RefLabelCard(props: {
  readonly environmentId: EnvironmentId;
  readonly label: RefLabel;
  readonly color: string;
}) {
  const { label, color } = props;
  const gt = useGT();
  const detached = label.kind === "head" && label.name === "HEAD";
  return (
    <div className="flex min-w-40 flex-col gap-1 py-0.5 text-xs">
      <span className="break-all font-medium">{detached ? gt`Detached HEAD` : label.name}</span>
      {label.kind === "head" && !detached ? (
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
          {gt`Checked out`}
        </span>
      ) : null}
      {(label.kind === "head" && !detached) || label.kind === "branch" ? (
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <LaptopIcon aria-hidden className="size-3 shrink-0" />
          {gt`Local branch`}
        </span>
      ) : null}
      {label.kind === "remote" ? (
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <CloudIcon aria-hidden className="size-3 shrink-0" />
          {gt`Remote branch`}
        </span>
      ) : null}
      {label.remotes.map((remote) => (
        <span key={remote} className="flex items-center gap-1.5 text-muted-foreground">
          <CloudIcon aria-hidden className="size-3 shrink-0" />
          <span className="break-all">
            {gt`In sync with ${{ remoteBranch: `${remote}/${label.name}` }}`}
          </span>
        </span>
      ))}
      {label.kind === "tag" ? (
        <span className="flex items-center gap-1.5 text-muted-foreground">
          <TagIcon aria-hidden className="size-3 shrink-0" />
          {gt`Tag`}
        </span>
      ) : null}
      {label.worktreePath !== null ? (
        <WorktreeDetails
          environmentId={props.environmentId}
          worktreePath={label.worktreePath}
          color={color}
        />
      ) : null}
    </div>
  );
}

const WORKTREE_THREAD_LIMIT = 5;

/** Where a branch is checked out, and the threads working there; mounted only while hovered. */
function WorktreeDetails(props: {
  readonly environmentId: EnvironmentId;
  readonly worktreePath: string;
  readonly color: string;
}) {
  const { environmentId, worktreePath, color } = props;
  const gt = useGT();
  const key = normalizeProjectPathForComparison(worktreePath);
  const inWorktree = (thread: {
    readonly environmentId?: EnvironmentId;
    readonly worktreePath: string | null;
  }) =>
    thread.worktreePath !== null && normalizeProjectPathForComparison(thread.worktreePath) === key;
  const open = useQuietThreadShells().filter(
    (thread) =>
      thread.environmentId === environmentId && thread.archivedAt === null && inWorktree(thread),
  );
  const archived = useArchivedThreadSnapshots([environmentId]);
  const archivedThreads = (
    archived.snapshots.find((entry) => entry.environmentId === environmentId)?.snapshot.threads ??
    []
  ).filter(inWorktree);
  const threads = [
    ...open.map((thread) => ({ id: thread.id, title: thread.title, archived: false })),
    ...archivedThreads.map((thread) => ({ id: thread.id, title: thread.title, archived: true })),
  ];
  return (
    <>
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <span className="size-2 shrink-0 rounded-full border" style={{ borderColor: color }} />
        {gt`Checked out in another worktree`}
      </span>
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <FolderGit2Icon aria-hidden className="size-3 shrink-0" />
        <span className="break-all">{formatWorktreePathForDisplay(worktreePath)}</span>
      </span>
      {threads.length > 0 ? (
        <ul className="flex flex-col gap-0.5 border-t pt-1">
          {threads.slice(0, WORKTREE_THREAD_LIMIT).map((thread) => (
            <li key={thread.id} className="flex min-w-0 items-center gap-1.5">
              <Link
                to="/$environmentId/$threadId"
                params={buildThreadRouteParams({ environmentId, threadId: thread.id })}
                className="min-w-0 truncate underline-offset-2 hover:underline"
              >
                {thread.title}
              </Link>
              {thread.archived ? (
                <span className="shrink-0 text-muted-foreground">{gt`Archived`}</span>
              ) : null}
            </li>
          ))}
          {threads.length > WORKTREE_THREAD_LIMIT ? (
            <li className="text-muted-foreground">
              {gt`${{ count: threads.length - WORKTREE_THREAD_LIMIT }} more`}
            </li>
          ) : null}
        </ul>
      ) : archived.isLoading ? null : (
        <span className="border-t pt-1 text-muted-foreground">{gt`No threads use this worktree`}</span>
      )}
    </>
  );
}

const DETAILS_MIN_HEIGHT = 120;
const LIST_MIN_HEIGHT = 96;

/** The commit details below the list, with a divider that resizes it for every commit alike. */
function DetailsPane(props: {
  readonly containerRef: RefObject<HTMLDivElement | null>;
  readonly children: ReactNode;
}) {
  const gt = useGT();
  const height = useGitGraphViewStore((state) => state.detailsHeight);
  const paneRef = useRef<HTMLDivElement | null>(null);
  const clamp = (value: number) => {
    const container = props.containerRef.current?.clientHeight ?? Infinity;
    return Math.round(
      Math.max(DETAILS_MIN_HEIGHT, Math.min(value, container - LIST_MIN_HEIGHT - 40)),
    );
  };
  const commit = (value: number) => useGitGraphViewStore.getState().setDetailsHeight(clamp(value));
  // Dragging writes the height straight to the pane and saves it once, on release.
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const pane = paneRef.current;
    if (!pane || event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture(event.pointerId);
    const startY = event.clientY;
    const startHeight = pane.offsetHeight;
    const onMove = (move: globalThis.PointerEvent) => {
      pane.style.height = `${clamp(startHeight + startY - move.clientY)}px`;
    };
    const onUp = () => {
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
      commit(pane.offsetHeight);
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    event.stopPropagation();
    commit(height + (event.key === "ArrowUp" ? 24 : -24));
  };
  return (
    <div
      ref={paneRef}
      className="relative flex shrink-0 flex-col border-t border-border/60"
      style={{ height: clamp(height) }}
    >
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label={gt`Resize commit details`}
        aria-valuenow={height}
        tabIndex={0}
        className="group absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize touch-none select-none outline-none"
        onPointerDown={onPointerDown}
        onKeyDown={onKeyDown}
      >
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-transparent transition-colors duration-150 group-hover:bg-border group-focus-visible:bg-primary/60 group-active:bg-primary/60"
        />
      </div>
      {props.children}
    </div>
  );
}

function GitGraphDetails(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly hash: string;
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
          <button
            type="button"
            aria-expanded={expanded}
            className="flex min-w-0 flex-1 items-start gap-1 text-start"
            onClick={() => setExpanded((current) => !current)}
          >
            {expanded ? (
              <ChevronDownIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronRightIcon className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            )}
            <span
              className={cn("min-w-0 font-medium text-sm", expanded ? "break-words" : "truncate")}
            >
              {commitSubject(commit.message)}
            </span>
          </button>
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
                  {commitBody(commit.message)}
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

/** A comparison's changed files with their totals, each file's diff folded until opened. */
function GitGraphFiles(props: {
  readonly environmentId: EnvironmentId;
  readonly previewInput: ReviewDiffPreviewInput;
  readonly sourceKind?: ReviewDiffPreviewSourceKind;
  /** Changes whenever the files may have, so a working-tree read refetches. */
  readonly revisionDetail?: string | null;
}) {
  const { environmentId, previewInput } = props;
  const sourceKind = props.sourceKind ?? "commit";
  const gt = useGT();
  const messages = useMessages();
  const query = reviewEnvironment.diffPreview({ environmentId, input: previewInput });
  const preview = useEnvironmentQuery(
    props.revisionDetail == null
      ? query
      : revisionedQuery(query, null, { detail: props.revisionDetail }),
    messages,
  );
  const source = preview.data?.sources.find((candidate) => candidate.kind === sourceKind) ?? null;
  const files = source?.files ?? [];
  const totals = files.reduce(
    (sum, file) => ({
      additions: sum.additions + file.additions,
      deletions: sum.deletions + file.deletions,
    }),
    { additions: 0, deletions: 0 },
  );
  return (
    <>
      <div className="flex shrink-0 items-center justify-between border-t border-border/60 px-3 py-1 text-muted-foreground">
        <span>
          {preview.isPending && files.length === 0 ? (
            <Spinner size="xs" tone="muted" />
          ) : (
            gt`${plural(
              { count: files.length },
              {
                one: part`${{ count: files.length }} changed file`,
                other: part`${{ count: files.length }} changed files`,
              },
            )}`
          )}
        </span>
        {files.length > 0 ? (
          <DiffStatLabel
            additions={totals.additions}
            deletions={totals.deletions}
            layout="inline"
          />
        ) : null}
      </div>
      {preview.error && files.length === 0 ? (
        <div className="px-3 py-2 text-muted-foreground">{preview.error}</div>
      ) : null}
      {source !== null && files.length > 0 ? (
        <GitGraphCommitDiff
          environmentId={environmentId}
          cwd={previewInput.cwd}
          source={source}
          previewInput={previewInput}
        />
      ) : null}
    </>
  );
}

/** The uncommitted changes against HEAD, staged and unstaged together, as the Diff panel shows them. */
function GitGraphWorkingChangesDetails(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly changes: GitGraphWorkingChanges;
  readonly statusDetail: string;
  readonly onOpen: () => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  return (
    <div className="flex min-h-0 flex-1 flex-col text-xs">
      <div className="flex shrink-0 items-center gap-1.5 px-3 pt-2 pb-1.5">
        <span className="min-w-0 truncate font-medium text-sm">{gt`Uncommitted changes`}</span>
        <WorkingChangesChips changes={props.changes} />
        <Button
          type="button"
          size="xs"
          variant="outline"
          className="ms-auto"
          onClick={props.onOpen}
        >
          {gt`Open in Diff panel`}
        </Button>
        <SharedTooltipTrigger
          render={
            <Button
              type="button"
              size="icon-micro"
              variant="ghost"
              aria-label={gt`Close uncommitted changes`}
              onClick={props.onClose}
            />
          }
          label={gt`Close uncommitted changes`}
        >
          <XIcon />
        </SharedTooltipTrigger>
      </div>
      <GitGraphFiles
        environmentId={props.environmentId}
        previewInput={{ cwd: props.cwd, sourceKind: "working-tree", metadataOnly: true }}
        sourceKind="working-tree"
        revisionDetail={props.statusDetail}
      />
    </div>
  );
}

/** The diff between two commits, from the older of the two to the newer. */
function GitGraphRangeDetails(props: {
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
