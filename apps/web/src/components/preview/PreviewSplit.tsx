// Fork: a maximized panel can show two browser tabs beside each other, optionally sharing one
// viewport size.
import { PREVIEW_VIEWPORT_MIN_DIMENSION } from "@t3tools/contracts/preview";
import type { PreviewAnnotationPayload } from "@t3tools/contracts/ipc";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T, useGT } from "gt-react";
import { ArrowLeftToLine, ArrowRightToLine, Columns2, Link2, X } from "lucide-react";
import { type CSSProperties, useEffect, useEffectEvent, useState } from "react";

import { useBrowserBreakpoints } from "~/browser/browserCompareSettings";
import { shownBrowserTabLabels } from "~/browser/browserTabLabel";
import { commitBrowserViewportChange } from "~/browser/browserViewportActions";
import { previewRuntimeTabId } from "~/browser/previewRuntimeTabId";
import type { ComposerImageAttachment } from "~/composerDraftStore";
import { RESIZABLE_WIDTH_PROPERTY, useResizableWidth } from "~/hooks/useResizableWidth";
import { observeResize } from "~/lib/observeResize";
import { type ThreadPreviewState, useThreadPreviewState } from "~/previewStateStore";
import {
  type RightPanelSurface,
  selectPreviewSplit,
  selectThreadRightPanelState,
  useRightPanelStore,
} from "~/rightPanelStore";
import { Button } from "~/components/ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";

import { BrowserTabLabelChip } from "./BrowserTabLabelChip";
import { PreviewBreakpointStrip } from "./PreviewBreakpointStrip";
import { PreviewPanel } from "./PreviewPanel";
import { requestPreviewNavigate, subscribePreviewWebviewFocus } from "./previewActionBus";
import { RightPanelResizeHandle } from "./RightPanelResizeHandle";

type PreviewSurface = Extract<RightPanelSurface, { kind: "preview" }>;

interface Props {
  readonly threadRef: ScopedThreadRef;
  readonly surface: PreviewSurface;
  readonly configuredUrls: ReadonlyArray<string>;
  readonly visible: boolean;
  readonly onSendAnnotation: (
    annotation: PreviewAnnotationPayload,
    image: ComposerImageAttachment | null,
  ) => void;
}

const SIDE_MIN_WIDTH = 320;
const SPLIT_WIDTH_STORAGE_KEY = "t3code:preview-split-left-width";

function tabNavStatus(state: ThreadPreviewState, tabId: string) {
  return state.desktopByTabId[tabId]?.navStatus ?? state.sessions[tabId]?.navStatus;
}

function tabUrl(state: ThreadPreviewState, tabId: string): string | null {
  const status = tabNavStatus(state, tabId);
  return status === undefined || status._tag === "Idle" ? null : status.url;
}

/** A browser tab in the panel, beside another one when the user split a maximized panel. */
export function PreviewSurfaceView(props: Props) {
  const { threadRef, surface } = props;
  const panel = useRightPanelStore((state) =>
    selectThreadRightPanelState(state.byThreadKey, threadRef),
  );
  const previewState = useThreadPreviewState(threadRef);
  const split = selectPreviewSplit(panel);
  const right =
    split === null ? undefined : panel.surfaces.find((entry) => entry.id === split.right);
  if (
    split !== null &&
    right?.kind === "preview" &&
    right.resourceId !== null &&
    surface.resourceId !== null
  ) {
    return (
      <PreviewSplitView
        {...props}
        leftTabId={surface.resourceId}
        rightTabId={right.resourceId}
        focus={split.focus}
        viewportsLinked={split.viewportsLinked}
        previewState={previewState}
      />
    );
  }
  const others =
    panel.maximized && surface.resourceId !== null
      ? panel.surfaces.filter(
          (entry): entry is PreviewSurface & { resourceId: string } =>
            entry.kind === "preview" && entry.resourceId !== null && entry.id !== surface.id,
        )
      : [];
  return (
    <PreviewPanel
      mode="embedded"
      threadRef={threadRef}
      tabId={surface.resourceId}
      configuredUrls={props.configuredUrls}
      visible={props.visible}
      onSendAnnotation={props.onSendAnnotation}
      splitControls={
        others.length === 0 ? undefined : (
          <SplitMenu
            others={others}
            previewState={previewState}
            onPick={(surfaceId) =>
              useRightPanelStore.getState().setPreviewSplit(threadRef, surfaceId)
            }
          />
        )
      }
    />
  );
}

function SplitMenu(props: {
  readonly others: ReadonlyArray<PreviewSurface & { resourceId: string }>;
  readonly previewState: ThreadPreviewState;
  readonly onPick: (surfaceId: string) => void;
}) {
  const gt = useGT();
  const tabTitle = (tabId: string) => {
    const status = tabNavStatus(props.previewState, tabId);
    if (status === undefined || status._tag === "Idle") return gt`New tab`;
    return ("title" in status && status.title) || status.url;
  };
  return (
    <Menu>
      <SharedTooltipTrigger
        render={
          <MenuTrigger
            render={
              <Button variant="ghost" size="icon-xs" type="button" aria-label={gt`Side by side`} />
            }
          />
        }
        label={
          <>
            <T>Show another tab side by side</T>
          </>
        }
      >
        <Columns2 />
      </SharedTooltipTrigger>
      <MenuPopup align="end" sideOffset={6} className="max-w-80">
        {props.others.map((other) => {
          const labels = shownBrowserTabLabels(
            other.label,
            props.previewState.sessions[other.resourceId],
            props.previewState.sessions,
          );
          return (
            <MenuItem key={other.id} onClick={() => props.onPick(other.id)}>
              {labels.map((label) => (
                <BrowserTabLabelChip key={`${label.color}:${label.text}`} label={label} />
              ))}
              <span className="min-w-0 truncate">{tabTitle(other.resourceId)}</span>
            </MenuItem>
          );
        })}
      </MenuPopup>
    </Menu>
  );
}

function PreviewSplitView(
  props: Props & {
    readonly leftTabId: string;
    readonly rightTabId: string;
    readonly focus: "left" | "right";
    readonly viewportsLinked: boolean;
    readonly previewState: ThreadPreviewState;
  },
) {
  const { threadRef, leftTabId, rightTabId, focus, viewportsLinked, previewState } = props;
  const gt = useGT();
  const breakpoints = useBrowserBreakpoints(threadRef.environmentId);
  const [rowSize, setRowSize] = useState({ width: 0, height: 0 });
  const rowWidth = rowSize.width;
  const half = Math.max(SIDE_MIN_WIDTH, Math.round(rowWidth / 2));
  const { width, setWidth, handlers } = useResizableWidth({
    storageKey: SPLIT_WIDTH_STORAGE_KEY,
    defaultWidth: half,
    minWidth: SIDE_MIN_WIDTH,
    maxWidth: Math.max(SIDE_MIN_WIDTH, rowWidth - SIDE_MIN_WIDTH),
    edge: "right",
  });
  const focusSide = (side: "left" | "right") =>
    useRightPanelStore.getState().focusPreviewSplitSide(threadRef, side);

  const focusedTabId = focus === "left" ? leftTabId : rightTabId;
  const focusedViewport = previewState.sessions[focusedTabId]?.viewport;
  const targetOf = (tabId: string) => ({
    threadRef,
    tabId,
    runtimeTabId: previewRuntimeTabId(threadRef, previewState.serverEpoch, tabId),
  });

  const toggleViewportsLinked = () => {
    const store = useRightPanelStore.getState();
    if (viewportsLinked) {
      store.setPreviewSplitViewportsLinked(threadRef, false);
      return;
    }
    if (focusedViewport !== undefined) {
      const other = focus === "left" ? rightTabId : leftTabId;
      void commitBrowserViewportChange(targetOf(other), focusedViewport).catch(() => undefined);
    }
    store.setPreviewSplitViewportsLinked(threadRef, true);
  };

  const pickSharedWidth = (next: number) => {
    // A filled viewport has no height of its own, so roughly match the pane's.
    const height =
      focusedViewport !== undefined && focusedViewport._tag !== "fill"
        ? focusedViewport.height
        : Math.max(PREVIEW_VIEWPORT_MIN_DIMENSION, rowSize.height - 80);
    void commitBrowserViewportChange(targetOf(focusedTabId), {
      _tag: "freeform",
      width: next,
      height,
    }).catch(() => undefined);
  };

  const onWebviewFocus = useEffectEvent((tabId: string) => {
    if (tabId === leftTabId) focusSide("left");
    else if (tabId === rightTabId) focusSide("right");
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- a page's webview takes focus outside the panel's DOM, so the side follows its focus events
  useEffect(() => subscribePreviewWebviewFocus((tabId) => onWebviewFocus(tabId)), []);

  const sideControls = (side: "left" | "right") => {
    const from = side === "left" ? leftTabId : rightTabId;
    const to = side === "left" ? rightTabId : leftTabId;
    const url = tabUrl(previewState, from);
    return (
      <>
        <SharedTooltipTrigger
          render={
            <Button
              variant="ghost"
              size="icon-xs"
              type="button"
              disabled={url === null}
              aria-label={gt`Open this page on the other side`}
              onClick={() => {
                if (url !== null) requestPreviewNavigate({ tabId: to, url });
              }}
            />
          }
          label={
            <>
              <T>Open this page on the other side</T>
            </>
          }
        >
          {side === "left" ? <ArrowRightToLine /> : <ArrowLeftToLine />}
        </SharedTooltipTrigger>
        {side === "right" ? (
          <>
            <SharedTooltipTrigger
              render={
                <Button
                  variant={viewportsLinked ? "secondary" : "ghost"}
                  size="icon-xs"
                  type="button"
                  aria-label={gt`Link viewport sizes`}
                  aria-pressed={viewportsLinked}
                  onClick={toggleViewportsLinked}
                />
              }
              label={
                viewportsLinked
                  ? gt`Stop sharing one viewport size`
                  : gt`Give both sides the same viewport size`
              }
            >
              <Link2 />
            </SharedTooltipTrigger>
            <SharedTooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-xs"
                  type="button"
                  aria-label={gt`Close side by side`}
                  onClick={() => useRightPanelStore.getState().setPreviewSplit(threadRef, null)}
                />
              }
              label={
                <>
                  <T>Close side by side</T>
                </>
              }
            >
              <X />
            </SharedTooltipTrigger>
          </>
        ) : null}
      </>
    );
  };

  const side = (which: "left" | "right") => (
    <PreviewPanel
      mode="embedded"
      threadRef={threadRef}
      tabId={which === "left" ? leftTabId : rightTabId}
      configuredUrls={props.configuredUrls}
      visible={props.visible}
      actionsEnabled={props.visible && focus === which}
      showBreakpoints={!viewportsLinked}
      onSendAnnotation={props.onSendAnnotation}
      splitControls={sideControls(which)}
    />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {viewportsLinked && breakpoints.length > 0 ? (
        <PreviewBreakpointStrip
          breakpoints={breakpoints}
          viewport={focusedViewport}
          onPickWidth={pickSharedWidth}
        />
      ) : null}
      <div
        ref={(row) =>
          row === null
            ? undefined
            : observeResize(row, () =>
                setRowSize({ width: row.clientWidth, height: row.clientHeight }),
              )
        }
        className="flex min-h-0 flex-1"
      >
        <div
          className="relative flex min-h-0 min-w-0 shrink-0 flex-col"
          style={
            {
              [RESIZABLE_WIDTH_PROPERTY]: `${width}px`,
              width: `var(${RESIZABLE_WIDTH_PROPERTY})`,
            } as CSSProperties
          }
          onPointerDownCapture={() => focusSide("left")}
          onDoubleClick={(event) => {
            if ((event.target as HTMLElement).closest('[role="separator"]')) setWidth(half);
          }}
        >
          {side("left")}
          <RightPanelResizeHandle
            handlers={handlers}
            label={gt`Resize side by side browsers`}
            className="right-0 left-auto translate-x-1/2"
          />
        </div>
        <div
          className="flex min-h-0 min-w-0 flex-1 flex-col border-l border-border/60"
          onPointerDownCapture={() => focusSide("right")}
        >
          {side("right")}
        </div>
      </div>
    </div>
  );
}
