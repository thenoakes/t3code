// Fork: which run each thread's GitHub tab has open, so the thread details card can open one.
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { create } from "zustand";

interface GithubRunsViewStore {
  readonly openRunByThread: Readonly<Record<string, number | null>>;
  readonly setOpenRun: (threadRef: ScopedThreadRef, runId: number | null) => void;
}

export const useGithubRunsViewStore = create<GithubRunsViewStore>()((set) => ({
  openRunByThread: {},
  setOpenRun: (threadRef, runId) =>
    set((state) => ({
      openRunByThread: { ...state.openRunByThread, [scopedThreadKey(threadRef)]: runId },
    })),
}));

export const useOpenGithubRun = (threadRef: ScopedThreadRef) =>
  useGithubRunsViewStore((state) => state.openRunByThread[scopedThreadKey(threadRef)] ?? null);
