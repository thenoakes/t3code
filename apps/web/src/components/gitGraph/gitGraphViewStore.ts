// Fork: where each thread's Git graph was left, for this session only.
import type { GitGraphLogResult, GitGraphScope } from "@t3tools/contracts/gitGraph";
import { create } from "zustand";

export interface GitGraphView {
  readonly scope: GitGraphScope;
  readonly selectedHash: string | null;
  /** A second commit, Cmd- or Ctrl-clicked, whose diff with the selected one the details show. */
  readonly compareHash: string | null;
  /** The first page as last reloaded in place; the first-page query's until then. */
  readonly firstPage: GitGraphLogResult | null;
  /** Pages after the first, each starting with the last commit of the one before. */
  readonly laterPages: ReadonlyArray<GitGraphLogResult>;
  /** The repository's refs stamp the history was last brought up to date with. */
  readonly refsStamp: string | null;
  /** Merges folded down to one row, hiding what they merged in. */
  readonly collapsedMerges: ReadonlyArray<string>;
  /** Text searched for in commit messages; empty when not searching. */
  readonly searchQuery: string;
}

export const DEFAULT_GIT_GRAPH_VIEW: GitGraphView = {
  scope: "current",
  selectedHash: null,
  compareHash: null,
  firstPage: null,
  laterPages: [],
  refsStamp: null,
  collapsedMerges: [],
  searchQuery: "",
};

interface GitGraphViewStore {
  readonly byKey: Readonly<Record<string, GitGraphView>>;
  readonly update: (key: string, patch: Partial<GitGraphView>) => void;
  /** One height for every commit's details, so the divider stays where it was left. */
  readonly detailsHeight: number;
  readonly setDetailsHeight: (height: number) => void;
  /** Whether stashes appear as rows, in every thread's graph. */
  readonly showStashes: boolean;
  readonly setShowStashes: (show: boolean) => void;
}

const DETAILS_HEIGHT_KEY = "nexus:git-graph:details-height";
const SHOW_STASHES_KEY = "nexus:git-graph:show-stashes";

function readShowStashes(): boolean {
  try {
    return localStorage.getItem(SHOW_STASHES_KEY) !== "false";
  } catch {
    return true;
  }
}

function readDetailsHeight(): number {
  try {
    const stored = Number(localStorage.getItem(DETAILS_HEIGHT_KEY));
    return Number.isFinite(stored) && stored > 0 ? stored : 260;
  } catch {
    return 260;
  }
}

export const gitGraphViewKey = (threadKey: string, cwd: string) => `${threadKey}\u0000${cwd}`;

export const useGitGraphViewStore = create<GitGraphViewStore>()((set) => ({
  byKey: {},
  detailsHeight: readDetailsHeight(),
  showStashes: readShowStashes(),
  setShowStashes: (showStashes) => {
    set({ showStashes });
    try {
      localStorage.setItem(SHOW_STASHES_KEY, String(showStashes));
    } catch {
      // Unavailable storage only loses the choice on reload.
    }
  },
  setDetailsHeight: (detailsHeight) => {
    set({ detailsHeight });
    try {
      localStorage.setItem(DETAILS_HEIGHT_KEY, String(detailsHeight));
    } catch {
      // Unavailable storage only loses the height on reload.
    }
  },
  update: (key, patch) =>
    set((state) => ({
      byKey: {
        ...state.byKey,
        [key]: { ...(state.byKey[key] ?? DEFAULT_GIT_GRAPH_VIEW), ...patch },
      },
    })),
}));

/** Read only when the list mounts, so scrolling never re-renders the panel. */
export const gitGraphScrollOffsets = new Map<string, number>();
