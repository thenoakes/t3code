// Fork: a Git history graph of the thread's checkout, as a right-panel tab.
import { LegendList, type LegendListRef } from "@legendapp/list/react";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import {
  AuthSourceControlWriteScope,
  type EnvironmentId,
  type GitGraphScope,
  type ScopedThreadRef,
} from "@t3tools/contracts";
import { T, useGT, useMessages } from "gt-react";
import { CloudDownloadIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent } from "react";

import { useDiffPanelStore } from "~/diffPanelStore";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useClientSettings } from "~/hooks/useSettings";
import { subscribeDocumentReturn } from "~/lib/documentActivity";
import { useRightPanelStore } from "~/rightPanelStore";
import { gitGraphEnvironment } from "~/state/gitGraph";
import { useEnvironmentQuery, useEnvironmentQuerySelector } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { vcsEnvironment } from "~/state/vcs";

import { Button } from "../ui/button";
import { RefreshIcon } from "../ui/refresh-icon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { DetailsPane } from "./details/DetailsPane";
import { GitGraphCommitDetails } from "./details/GitGraphCommitDetails";
import { GitGraphRangeDetails } from "./details/GitGraphRangeDetails";
import { GitGraphWorkingChangesDetails } from "./details/GitGraphWorkingChangesDetails";
import {
  continuesFrom,
  headCommitHash,
  joinPages,
  stepSelection,
  WORKING_CHANGES_HASH,
  workingChangesCommit,
} from "./gitGraph.logic";
import { LANE_WIDTH, ROW_HEIGHT } from "./gitGraphGeometry";
import { graphItem, layoutVisible, type GraphItem } from "./gitGraphLayout";
import {
  DEFAULT_GIT_GRAPH_VIEW,
  type GitGraphView,
  gitGraphScrollOffsets,
  gitGraphViewKey,
  useGitGraphViewStore,
} from "./gitGraphViewStore";
import { gitGraphFailureDetail, GitGraphPushDialog } from "./GitGraphPushDialog";
import { GitGraphRow } from "./GitGraphRow";
import { GitGraphSearchBox } from "./GitGraphSearchBox";
import {
  GitGraphWorkingChangesRow,
  workingChangeCount,
  workingChangesKey,
  workingTreeStatusKey,
  type WorkingChangesAction,
} from "./GitGraphWorkingChangesRow";

const PAGE_SIZE = 300;
// How far back stepping to a search hit loads history before giving up.
const SEARCH_MAX_PAGES = 40;
const NO_HITS: ReadonlyArray<string> = [];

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
          <GitGraphCommitDetails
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
