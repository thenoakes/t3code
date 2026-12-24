// Fork: a Git history graph of the thread's checkout, as a right-panel tab.
import { LegendList, type LegendListRef } from "@legendapp/list/react";
import { scopedThreadKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { AuthSourceControlWriteScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { GitGraphLogResult, GitGraphScope, GitGraphStash } from "@t3tools/contracts/gitGraph";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { part, plural, T, useGT, useMessages } from "gt-react";
import { ArchiveIcon, CloudDownloadIcon } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, type KeyboardEvent } from "react";

import { useOpenLink } from "~/browser/useOpenLink";
import { useComposerDraftStore } from "~/composerDraftStore";
import { useDiffPanelStore } from "~/diffPanelStore";
import { useNewThreadHandler } from "~/hooks/useHandleNewThread";
import { useNowMinute } from "~/hooks/useNowMinute";
import { useClientSettings } from "~/hooks/useSettings";
import { subscribeDocumentReturn } from "~/lib/documentActivity";
import { useOpenIssueLink } from "~/lib/openIssueLink";
import { useOpenChangeRequestLink } from "~/lib/openPullRequestLink";
import { useRightPanelStore } from "~/rightPanelStore";
import { useProject, useQuietThreadShellSelector, useThreadWorkspace } from "~/state/entities";
import { gitGraphEnvironment } from "~/state/gitGraph";
import { issueTrackerEnvironment } from "~/state/issueTrackers";
import { useEnvironmentQuery, useEnvironmentQuerySelector } from "~/state/query";
import { useEnvironmentScope } from "~/state/session";
import { useAtomCommand } from "~/state/use-atom-command";
import { vcsEnvironment } from "~/state/vcs";

import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from "../ui/alert-dialog";
import { Button } from "../ui/button";
import { RefreshIcon } from "../ui/refresh-icon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import { toastManager } from "../ui/toast";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { DetailsPane } from "./details/DetailsPane";
import type { OpenCommitReference } from "./CommitMessageText";
import { commitReferenceContext } from "./commitReferences";
import { type GitGraphRefNameRequest, GitGraphRefNameDialog } from "./GitGraphRefNameDialog";
import { type GitGraphResetDone, GitGraphResetDialog } from "./GitGraphResetDialog";
import { GitGraphCommitDetails } from "./details/GitGraphCommitDetails";
import { GitGraphRangeDetails } from "./details/GitGraphRangeDetails";
import { GitGraphStashDetails } from "./details/GitGraphStashDetails";
import { GitGraphWorkingChangesDetails } from "./details/GitGraphWorkingChangesDetails";
import {
  continuesFrom,
  headCommitHash,
  joinPages,
  nextPageSkip,
  stepSelection,
  WORKING_CHANGES_HASH,
  workingChangesCommit,
} from "./gitGraph.logic";
import { copyText, type GitGraphCommitAction } from "./gitGraphContextMenu";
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
import { GitGraphStashRow } from "./GitGraphStashRow";
import { useGitGraphStashActions } from "./useGitGraphStashActions";
import {
  GitGraphWorkingChangesRow,
  workingChangeCount,
  workingChangesKey,
  workingTreeStatusKey,
  type WorkingChangesAction,
} from "./GitGraphWorkingChangesRow";

const PAGE_SIZE = 300;
// History moving mid-reload starts the reload again, this many times at most.
const RELOAD_ATTEMPTS = 3;
// How far back stepping to a search hit loads history before giving up.
const SEARCH_MAX_PAGES = 40;
const NO_HITS: ReadonlyArray<string> = [];
const NO_STASHES: ReadonlyArray<GitGraphStash> = [];
const stampOf = (result: AsyncResult.AsyncResult<string, unknown>) =>
  AsyncResult.getOrElse(result, () => null);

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
  const [refName, setRefName] = useState<GitGraphRefNameRequest | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{
    readonly refKind: "branch" | "tag";
    readonly name: string;
    readonly unreferenced: number;
  } | null>(null);
  const runCreateRef = useAtomCommand(gitGraphEnvironment.createRef, { reportFailure: false });
  const runRenameBranch = useAtomCommand(gitGraphEnvironment.renameBranch, {
    reportFailure: false,
  });
  const runDeleteRef = useAtomCommand(gitGraphEnvironment.deleteRef, { reportFailure: false });
  const readDetails = useAtomCommand(gitGraphEnvironment.commitDetailsOnce, {
    reportFailure: false,
  });
  const [resetHash, setResetHash] = useState<string | null>(null);
  const runReset = useAtomCommand(gitGraphEnvironment.reset, { reportFailure: false });
  const agentWorking = useQuietThreadShellSelector(threadRef, (shell) =>
    shell === null ? false : isThreadWorking(shell),
  );
  const newThread = useNewThreadHandler();
  const serverWorkspace = useThreadWorkspace(threadRef);
  const draftThread = useComposerDraftStore((store) => store.getDraftThreadByRef(threadRef));
  const projectRef = serverWorkspace
    ? scopeProjectRef(threadRef.environmentId, serverWorkspace.projectId)
    : draftThread
      ? scopeProjectRef(draftThread.environmentId, draftThread.projectId)
      : null;
  const project = useProject(projectRef);
  const issueTrackers = useEnvironmentQuery(
    issueTrackerEnvironment.connections({ environmentId, input: {} }),
  ).data;
  const references = commitReferenceContext(project?.repositoryIdentity, issueTrackers);
  const openChangeRequestLink = useOpenChangeRequestLink(threadRef);
  const openIssueLink = useOpenIssueLink(threadRef);
  const openLink = useOpenLink(threadRef);
  // Pull requests and issues open beside the thread where the app can show them.
  const openReference: OpenCommitReference = (event, url) => {
    event.stopPropagation();
    if (
      openChangeRequestLink(event, url, undefined, environmentId) ||
      openIssueLink(event, url, environmentId, issueTrackers ?? undefined)
    )
      return;
    event.preventDefault();
    void openLink(url, { event });
  };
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

  const first = view.firstPage ?? firstPage.data;
  const pages = first ? joinPages(first, view.laterPages) : [];
  const loadedCommits = pages.flatMap((page) => page.commits);
  const working =
    first !== null && changes !== null && workingChangeCount(changes) > 0
      ? workingChangesCommit(headCommitHash(loadedCommits))
      : null;
  const stashesQuery = useEnvironmentQuery(
    gitGraphEnvironment.stashes({ environmentId, input: { cwd } }),
    messages,
  );
  const allStashes = stashesQuery.data?.stashes ?? NO_STASHES;
  const showStashes = useGitGraphViewStore((state) => state.showStashes);
  // The current scope shows the stashes made on the checked-out branch, or on a detached HEAD.
  const headRef = loadedCommits
    .find((commit) => commit.refs.some((ref) => ref.kind === "head"))
    ?.refs.find((ref) => ref.kind === "head");
  const headBranch = headRef === undefined || headRef.name === "HEAD" ? null : headRef.name;
  const stashes = showStashes
    ? view.scope === "all"
      ? allStashes
      : allStashes.filter((stash) => stash.branch === headBranch)
    : NO_STASHES;
  const stashByHash = new Map(stashes.map((stash) => [stash.hash, stash]));
  const graph = layoutVisible(pages, view.collapsedMerges, working, stashes);
  const hashes = graph.commits.map((commit) => commit.hash);
  const items = graph.rows.map((row, index) => graphItem(graph.commits[index]!, row));
  const nowMs = Date.parse(useNowMinute());
  const timestampFormat = useClientSettings((settings) => settings.timestampFormat);
  const graphWidth = graph.columns * LANE_WIDTH;

  const [reloading, setReloading] = useState(false);
  const reloadRun = useRef({ running: false, again: false });
  // Reloads as many pages as are loaded and swaps them in at once, so the list keeps its place.
  const reloadHistory = async () => {
    const run = reloadRun.current;
    if (run.running) {
      run.again = true;
      return;
    }
    run.running = true;
    setReloading(true);
    for (let attempt = 0; attempt < RELOAD_ATTEMPTS; attempt++) {
      run.again = false;
      const current = useGitGraphViewStore.getState().byKey[viewKey] ?? DEFAULT_GIT_GRAPH_VIEW;
      const depth = 1 + current.laterPages.length;
      const loaded: GitGraphLogResult[] = [];
      while (loaded.length < depth) {
        const last = loaded.at(-1);
        if (last && !last.hasMore) break;
        const result = await loadPage({
          environmentId,
          input: {
            cwd,
            scope: current.scope,
            skip: last ? nextPageSkip(loaded) : 0,
            limit: PAGE_SIZE,
          },
        });
        if (result._tag !== "Success") break;
        if (last && !continuesFrom(last, result.value)) {
          run.again = true;
          break;
        }
        loaded.push(result.value);
      }
      const latest = useGitGraphViewStore.getState().byKey[viewKey] ?? DEFAULT_GIT_GRAPH_VIEW;
      if (loaded.length > 0 && latest.scope === current.scope) {
        updateView({ firstPage: loaded[0]!, laterPages: loaded.slice(1) });
      }
      if (!run.again) break;
    }
    run.running = false;
    setReloading(false);
  };
  const refresh = () => {
    void reloadHistory();
    search.refresh();
    workingQuery.refresh();
    stashesQuery.refresh();
  };
  const stashActions = useGitGraphStashActions({
    environmentId,
    cwd,
    threadId: threadRef.threadId,
    projectRef,
    onChanged: () => {
      workingQuery.refresh();
      stashesQuery.refresh();
    },
    onGone: (hash) => {
      if (useGitGraphViewStore.getState().byKey[viewKey]?.selectedHash === hash) select(null);
    },
  });
  // Agents, terminals and other checkouts of the repository move refs without telling the panel.
  const refsStamp = useEnvironmentQuerySelector(
    gitGraphEnvironment.refsStamp({ environmentId, input: { cwd } }),
    stampOf,
  );
  const onRefsMoved = useEffectEvent((stamp: string) => {
    const seen = view.refsStamp;
    updateView({ refsStamp: stamp });
    if (seen !== null) refresh();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reloads history when the server reports the repository's refs moved
  useEffect(() => {
    if (refsStamp !== null && refsStamp !== view.refsStamp) onRefsMoved(refsStamp);
  }, [refsStamp, view.refsStamp]);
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
      firstPage: null,
      laterPages: [],
      collapsedMerges: [],
    });
    // The new scope's first page may be cached from before history last moved.
    void reloadHistory();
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
      const result = await loadPage({
        environmentId,
        input: { cwd, scope: view.scope, skip: nextPageSkip(loaded), limit: PAGE_SIZE },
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
    const hidden = !layoutVisible(loaded, view.collapsedMerges, working, stashes).commits.some(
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
      hash === WORKING_CHANGES_HASH ||
      stashByHash.has(view.selectedHash) ||
      stashByHash.has(hash)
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
    setMergeCollapsed(hash, graph.mergeStates.get(hash) !== "collapsed");
  const onCommitAction = async (action: GitGraphCommitAction) => {
    switch (action.kind) {
      case "push":
        return setPushBranch(action.branch);
      case "create-ref":
        return setRefName({ action: "create", kind: action.refKind, hash: action.hash });
      case "rename-branch":
        return setRefName({ action: "rename", from: action.name });
      case "delete-ref":
        return deleteRef(action.refKind, action.name, false);
      case "new-thread":
        if (projectRef === null) return;
        // A new worktree, so the thread's own checkout is left as it is.
        await newThread(projectRef, {
          branch: action.base,
          worktreePath: null,
          envMode: "worktree",
          startFromOrigin: false,
        });
        return;
      case "reset":
        return setResetHash(action.hash);
      case "copy-message": {
        const result = await readDetails({ environmentId, input: { cwd, hash: action.hash } });
        if (result._tag === "Success")
          return copyText(messages, result.value.message, "commit message");
        toastManager.add({ type: "error", title: gt`Could not read the commit message` });
        return;
      }
    }
  };
  const failureToast = (title: string, result: Parameters<typeof gitGraphFailureDetail>[0]) =>
    toastManager.add({
      type: "error",
      title,
      description: gitGraphFailureDetail(result, messages) ?? undefined,
    });
  // Kept when it alone reaches commits, until the dialog confirms; otherwise gone with an Undo.
  const deleteRef = async (refKind: "branch" | "tag", name: string, force: boolean) => {
    setConfirmDelete(null);
    const result = await runDeleteRef({
      environmentId,
      input: { cwd, kind: refKind, name, force },
    });
    if (result._tag !== "Success") {
      failureToast(
        refKind === "branch"
          ? gt`Could not delete branch ${{ name }}`
          : gt`Could not delete tag ${{ name }}`,
        result,
      );
      return;
    }
    const { deleted, target, unreferenced } = result.value;
    if (!deleted) return setConfirmDelete({ refKind, name, unreferenced });
    const id = toastManager.add({
      type: "success",
      title: refKind === "branch" ? gt`Deleted branch ${{ name }}` : gt`Deleted tag ${{ name }}`,
      actionProps: {
        children: gt`Undo`,
        onClick: () => {
          toastManager.close(id);
          void runCreateRef({ environmentId, input: { cwd, kind: refKind, name, target } }).then(
            (restored) =>
              restored._tag === "Success"
                ? undefined
                : failureToast(gt`Could not restore ${{ name }}`, restored),
          );
        },
      },
    });
  };
  const onRenamed = (from: string, to: string) => {
    const id = toastManager.add({
      type: "success",
      title: gt`Renamed ${{ from }} to ${{ to }}`,
      actionProps: {
        children: gt`Undo`,
        onClick: () => {
          toastManager.close(id);
          void runRenameBranch({ environmentId, input: { cwd, from: to, to: from } }).then(
            (restored) =>
              restored._tag === "Success"
                ? undefined
                : failureToast(gt`Could not rename ${{ to }} back`, restored),
          );
        },
      },
    });
  };
  const onReset = (done: GitGraphResetDone) => {
    setResetHash(null);
    const shortHash = done.target.slice(0, 7);
    const id = toastManager.add({
      type: "success",
      title: done.branch
        ? gt`Reset ${{ branch: done.branch }} to ${{ hash: shortHash }}`
        : gt`Reset HEAD to ${{ hash: shortHash }}`,
      actionProps: {
        children: gt`Undo`,
        onClick: () => {
          toastManager.close(id);
          void undoReset(done);
        },
      },
    });
  };
  const undoReset = async (done: GitGraphResetDone) => {
    const result = await runReset({
      environmentId,
      input: { cwd, target: done.previous, mode: done.mode, expectedHead: done.target },
    });
    if (result._tag === "Success") return;
    toastManager.add({
      type: "error",
      title: gt`Could not undo the reset`,
      description: gitGraphFailureDetail(result, messages) ?? undefined,
    });
  };
  const commitMenu = {
    canWrite,
    onAction: (action: GitGraphCommitAction) => void onCommitAction(action),
  };
  const openDiff = (hash: string) => {
    const stash = stashByHash.get(hash);
    if (stash) {
      if (canWrite) stashActions.run("pop", stash);
      return;
    }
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
      const state = graph.mergeStates.get(view.selectedHash);
      const collapse = event.key === "ArrowLeft";
      if (state === (collapse ? "expanded" : "collapsed")) {
        event.preventDefault();
        setMergeCollapsed(view.selectedHash, collapse);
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
                variant={showStashes ? "ghost" : "ghost-muted"}
                aria-label={gt`Show stashes`}
                aria-pressed={showStashes}
                className="relative"
                onClick={() => useGitGraphViewStore.getState().setShowStashes(!showStashes)}
              />
            }
            label={
              showStashes
                ? gt`Hide stashes`
                : allStashes.length > 0
                  ? gt`Show ${{ count: allStashes.length }} stashes`
                  : gt`Show stashes`
            }
          >
            <ArchiveIcon />
            {!showStashes && allStashes.length > 0 ? (
              <span
                aria-hidden
                className="absolute top-1 right-1 size-1.5 rounded-full bg-muted-foreground"
              />
            ) : null}
          </SharedTooltipTrigger>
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
            <RefreshIcon size="sm" refreshing={firstPage.isPending || reloading} />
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
        {first === null ? (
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
            extraData={`${view.selectedHash}|${view.compareHash}|${view.collapsedMerges.join()}|${graphWidth}|${nowMs}|${timestampFormat}|${environmentId}|${search.dataUpdatedAt}|${workingChangesKey(changes)}|${changesAction}|${canWrite}|${stashActions.pendingHash}`}
            estimatedItemSize={ROW_HEIGHT}
            getFixedItemSize={() => ROW_HEIGHT}
            drawDistance={ROW_HEIGHT * 20}
            initialScrollOffset={gitGraphScrollOffsets.get(viewKey) ?? 0}
            // New commits arriving above keep the rows being read where they are.
            maintainVisibleContentPosition={{ data: true }}
            onScroll={(event) =>
              gitGraphScrollOffsets.set(viewKey, event.nativeEvent.contentOffset.y)
            }
            onEndReached={loadMore}
            onEndReachedThreshold={1}
            className="h-full overflow-x-hidden overscroll-y-contain"
            renderItem={({ item }) => {
              const stash = stashByHash.get(item.commit.hash);
              return stash ? (
                <GitGraphStashRow
                  stash={stash}
                  row={item.row}
                  graphWidth={graphWidth}
                  selected={view.selectedHash === stash.hash}
                  pending={stashActions.pendingHash === stash.hash}
                  canWrite={canWrite}
                  nowMs={nowMs}
                  timestampFormat={timestampFormat}
                  onSelect={select}
                  onAction={stashActions.run}
                />
              ) : item.commit.hash === WORKING_CHANGES_HASH && changes !== null ? (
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
                  mergeState={graph.mergeStates.get(item.commit.hash) ?? null}
                  onToggleMerge={toggleMerge}
                  highlight={hitSet.has(item.commit.hash) ? view.searchQuery.trim() : null}
                  onSelect={select}
                  onCompare={compare}
                  onOpen={openDiff}
                  menu={commitMenu}
                  references={references}
                  onOpenReference={openReference}
                />
              );
            }}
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
      ) : view.selectedHash !== null && stashByHash.has(view.selectedHash) ? (
        <DetailsPane containerRef={containerRef}>
          <GitGraphStashDetails
            key={view.selectedHash}
            environmentId={environmentId}
            cwd={cwd}
            stash={stashByHash.get(view.selectedHash)!}
            canWrite={canWrite}
            pending={stashActions.pendingHash !== null}
            onAction={stashActions.run}
            onClose={() => select(null)}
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
            references={references}
            onOpenReference={openReference}
            onJump={select}
            onClose={() => select(null)}
          />
        </DetailsPane>
      ) : null}
      {stashActions.dialog}
      {refName === null ? null : (
        <GitGraphRefNameDialog
          environmentId={environmentId}
          cwd={cwd}
          request={refName}
          onClose={() => setRefName(null)}
          onDone={(name) => {
            setRefName(null);
            if (refName.action === "rename") return onRenamed(refName.from, name);
            toastManager.add({
              type: "success",
              title:
                refName.kind === "branch"
                  ? gt`Created branch ${{ name }}`
                  : gt`Created tag ${{ name }}`,
            });
          }}
        />
      )}
      <AlertDialog
        open={confirmDelete !== null}
        onOpenChange={(open) => (open ? undefined : setConfirmDelete(null))}
      >
        <AlertDialogPopup>
          {confirmDelete === null ? null : (
            <>
              <AlertDialogHeader>
                <AlertDialogTitle>
                  {confirmDelete.refKind === "branch"
                    ? gt`Delete branch ${{ name: confirmDelete.name }}?`
                    : gt`Delete tag ${{ name: confirmDelete.name }}?`}
                </AlertDialogTitle>
                <AlertDialogDescription>
                  {gt`${plural(
                    { count: confirmDelete.unreferenced },
                    {
                      one: part`It is the only ref to ${{ count: confirmDelete.unreferenced }} commit; Undo on the notice that follows brings it back.`,
                      other: part`It is the only ref to ${{ count: confirmDelete.unreferenced }} commits; Undo on the notice that follows brings them back.`,
                    },
                  )}`}
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogClose render={<Button variant="outline" />}>
                  <T>Cancel</T>
                </AlertDialogClose>
                <Button
                  variant="destructive"
                  onClick={() => void deleteRef(confirmDelete.refKind, confirmDelete.name, true)}
                >
                  {confirmDelete.refKind === "branch" ? <T>Delete branch</T> : <T>Delete tag</T>}
                </Button>
              </AlertDialogFooter>
            </>
          )}
        </AlertDialogPopup>
      </AlertDialog>
      {resetHash === null ? null : (
        <GitGraphResetDialog
          environmentId={environmentId}
          cwd={cwd}
          hash={resetHash}
          agentWorking={agentWorking}
          onClose={() => setResetHash(null)}
          onReset={onReset}
        />
      )}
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
