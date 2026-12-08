// Fork: where each thread's Git graph was left, for this session only.
import type { GitGraphLogResult, GitGraphScope } from "@t3tools/contracts";
import { create } from "zustand";

export interface GitGraphView {
  readonly scope: GitGraphScope;
  readonly selectedHash: string | null;
  /** A second commit, Cmd- or Ctrl-clicked, whose diff with the selected one the details show. */
  readonly compareHash: string | null;
  /** Pages after the first, each starting with the last commit of the one before. */
  readonly laterPages: ReadonlyArray<GitGraphLogResult>;
  /** Merges folded down to one row, hiding what they merged in. */
  readonly collapsedMerges: ReadonlyArray<string>;
  /** Text searched for in commit messages; empty when not searching. */
  readonly searchQuery: string;
}

export const DEFAULT_GIT_GRAPH_VIEW: GitGraphView = {
  scope: "current",
  selectedHash: null,
  compareHash: null,
  laterPages: [],
  collapsedMerges: [],
  searchQuery: "",
};

interface GitGraphViewStore {
  readonly byKey: Readonly<Record<string, GitGraphView>>;
  readonly update: (key: string, patch: Partial<GitGraphView>) => void;
  /** One height for every commit's details, so the divider stays where it was left. */
  readonly detailsHeight: number;
  readonly setDetailsHeight: (height: number) => void;
}

const DETAILS_HEIGHT_KEY = "nexus:git-graph:details-height";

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
