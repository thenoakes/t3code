// Fork: a side-by-side split whose viewports are linked resizes both tabs together.
import type { PreviewViewportSize } from "@t3tools/contracts/preview";
import { create } from "zustand";

import { readThreadPreviewState } from "~/previewStateStore";
import {
  selectPreviewSplit,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "~/rightPanelStore";

import type { BrowserViewportTarget } from "./browserViewportActions";
import { previewRuntimeTabId } from "./previewRuntimeTabId";

/** The other tab of a side-by-side split whose viewports are linked. */
export function linkedBrowserViewportPartner(
  target: BrowserViewportTarget,
): BrowserViewportTarget | null {
  const { threadRef } = target;
  const panel = selectThreadRightPanelState(useRightPanelStore.getState().byThreadKey, threadRef);
  const split = selectPreviewSplit(panel);
  if (split === null || !split.viewportsLinked) return null;
  const tabOf = (surfaceId: string) => {
    const surface = panel.surfaces.find((entry) => entry.id === surfaceId);
    return surface?.kind === "preview" ? surface.resourceId : null;
  };
  const left = tabOf(split.left);
  const right = tabOf(split.right);
  const tabId = target.tabId === left ? right : target.tabId === right ? left : null;
  if (tabId === null) return null;
  const { serverEpoch } = readThreadPreviewState(threadRef);
  return { threadRef, tabId, runtimeTabId: previewRuntimeTabId(threadRef, serverEpoch, tabId) };
}

/** A drag in progress on a linked partner, keyed by the runtime tab that mirrors it. */
export const useMirroredViewportDragStore = create<{
  readonly byRuntimeTabId: Readonly<Record<string, PreviewViewportSize>>;
}>(() => ({ byRuntimeTabId: {} }));

export function setMirroredViewportDrag(
  runtimeTabId: string,
  size: PreviewViewportSize | null,
): void {
  useMirroredViewportDragStore.setState(({ byRuntimeTabId }) => {
    if (size === null) {
      if (!(runtimeTabId in byRuntimeTabId)) return { byRuntimeTabId };
      const { [runtimeTabId]: _removed, ...rest } = byRuntimeTabId;
      return { byRuntimeTabId: rest };
    }
    return { byRuntimeTabId: { ...byRuntimeTabId, [runtimeTabId]: size } };
  });
}
