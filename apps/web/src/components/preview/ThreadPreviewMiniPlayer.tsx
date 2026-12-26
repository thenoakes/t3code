import { useAtomValue } from "@effect/atom-react";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";

import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { previewPdfAssetUrl } from "@t3tools/shared/preview";
import { useEnvironmentHttpBaseUrl } from "~/state/environments";
import { PanelRightIcon, PictureInPicture2, XIcon } from "lucide-react";
import {
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  useEffect,
  useEffectEvent,
  useRef,
} from "react";
import { useMessages, T, useGT } from "gt-react";

import { useChatCanvas } from "../chat/ChatCanvasContext";
import { BrowserSurfaceSlot } from "~/browser/BrowserSurfaceSlot";
import {
  findActiveBrowserRecordingRuntimeTabId,
  useActiveBrowserRecordingTabIds,
} from "~/browser/browserRecording";
import type { BrowserViewportResizeDirection } from "~/browser/browserViewportLayout";
import { previewRuntimeTabId } from "~/browser/previewRuntimeTabId";
import { type ServerBrowserHandle, ServerBrowserSurface } from "~/browser/ServerBrowserSurface";
import {
  closeServerPictureInPicture,
  openServerPictureInPicture,
  serverPictureInPictureKey,
  supportsServerPictureInPicture,
  useServerPictureInPictureKey,
} from "~/browser/serverPictureInPicture";
import { Button } from "~/components/ui/button";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import { toastManager } from "~/components/ui/toast";
import { cn } from "~/lib/utils";
import {
  type PreviewMiniPlayerSize,
  type PreviewMiniPlayerSource,
  type PreviewMiniPlayerState,
  browserMiniPlayerSource,
  previewMiniPlayerSourceKey,
  previewMiniPlayerSourceThreadRef,
  usePreviewMiniPlayerStore,
} from "~/previewMiniPlayerStore";
import { whenPreviewTabKnown } from "~/previewStateStore";
import { useRightPanelStore } from "~/rightPanelStore";
import { useDeviceState } from "~/state/device";

import { deviceStreamScreenAtom } from "../device/deviceStreamScreen";
import { DeviceStreamView } from "../device/DeviceStreamView";
import { previewBridge } from "./previewBridge";
import { PreviewUnreachable } from "./PreviewUnreachable";
import { showPreviewPopup } from "./showPreviewPopup";
import {
  type PreviewMiniPlayerGesture,
  settlePreviewMiniPlayerResize,
  stepPreviewMiniPlayerGesture,
} from "./previewMiniPlayerGesture";
import {
  PREVIEW_MINI_PLAYER_CORNER_RADIUS,
  PREVIEW_MINI_PLAYER_PRESET_BOXES,
  PREVIEW_MINI_PLAYER_TITLE_BAR_HEIGHT,
  PREVIEW_MINI_PLAYER_WEBVIEW_Z_INDEX,
  type PreviewMiniPlayerFrame,
  type PreviewMiniPlayerPreset,
  previewMiniPlayerPresetWidth,
  type PreviewMiniPlayerSourceSize,
  resolveDeviceMiniPlayerCornerRadius,
  resolveDeviceMiniPlayerSourceSize,
} from "./previewMiniPlayerLayout";
import {
  miniPlayerDeviceViewId,
  streamedSourceKey,
  useBrowserMiniPlayerSource,
  useControlBarHeight,
  useHeldSourceSize,
  useStreamedSourceSize,
} from "./threadPreviewMiniPlayerState";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { useOwnerWindow } from "~/lib/ownerWindow";

interface Props {
  readonly threadRef: ScopedThreadRef;
  readonly miniPlayer: PreviewMiniPlayerState;
}

const frameCornerRadius = () => PREVIEW_MINI_PLAYER_CORNER_RADIUS;

const PRESETS = Object.keys(
  PREVIEW_MINI_PLAYER_PRESET_BOXES,
) as ReadonlyArray<PreviewMiniPlayerPreset>;
const isPreset = (value: unknown): value is PreviewMiniPlayerPreset =>
  typeof value === "string" && value in PREVIEW_MINI_PLAYER_PRESET_BOXES;

const RESIZE_HANDLES: ReadonlyArray<{
  readonly direction: BrowserViewportResizeDirection;
  readonly className: string;
}> = [
  { direction: "north", className: "inset-x-0 -top-1 h-2 cursor-ns-resize" },
  { direction: "south", className: "inset-x-0 -bottom-1 h-2 cursor-ns-resize" },
  { direction: "west", className: "inset-y-0 -left-1 w-2 cursor-ew-resize" },
  { direction: "east", className: "inset-y-0 -right-1 w-2 cursor-ew-resize" },
  { direction: "northwest", className: "-left-2 -top-2 size-4 cursor-nwse-resize" },
  { direction: "northeast", className: "-right-2 -top-2 size-4 cursor-nesw-resize" },
  { direction: "southwest", className: "-bottom-2 -left-2 size-4 cursor-nesw-resize" },
  { direction: "southeast", className: "-bottom-2 -right-2 size-4 cursor-nwse-resize" },
];

export function ThreadPreviewMiniPlayer({ threadRef, miniPlayer }: Props) {
  const { source } = miniPlayer;
  return source.kind === "browser" ? (
    <BrowserMiniPlayer
      key={source.tabId}
      threadRef={threadRef}
      tabId={source.tabId}
      miniPlayer={miniPlayer}
    />
  ) : (
    <DeviceMiniPlayer
      key={previewMiniPlayerSourceKey(source)}
      threadRef={threadRef}
      source={source}
      miniPlayer={miniPlayer}
    />
  );
}

function BrowserMiniPlayer({
  threadRef: hostRef,
  tabId,
  miniPlayer,
}: Props & { readonly tabId: string }) {
  const m = useMessages();
  const gt = useGT();
  const threadRef = previewMiniPlayerSourceThreadRef(hostRef, miniPlayer.source);
  const foreign = threadRef !== hostRef;
  const httpBaseUrl = useEnvironmentHttpBaseUrl(threadRef.environmentId);
  const { serverEpoch, snapshot, desktopOverlay, serverTab, sourceSize } =
    useBrowserMiniPlayerSource(threadRef, tabId);
  const runtimeTabId = previewRuntimeTabId(threadRef, serverEpoch, tabId);
  const recordingTabIds = useActiveBrowserRecordingTabIds();
  const recording =
    recordingTabIds.has(runtimeTabId) ||
    findActiveBrowserRecordingRuntimeTabId(threadRef, tabId) !== null;
  const serverSurfaceRef = useRef<ServerBrowserHandle | null>(null);
  const serverPictureInPicture =
    useServerPictureInPictureKey() === serverPictureInPictureKey(threadRef.threadId, tabId);
  const viewportKey = streamedSourceKey(
    threadRef,
    previewMiniPlayerSourceKey(browserMiniPlayerSource(tabId)),
  );

  const openInPanel = () => {
    usePreviewMiniPlayerStore.getState().close(hostRef);
    useRightPanelStore.getState().openBrowser(hostRef, tabId);
  };

  const toggleNativePictureInPicture = async () => {
    try {
      if (serverTab) {
        if (serverPictureInPicture) closeServerPictureInPicture();
        else
          await openServerPictureInPicture({
            ...threadRef,
            tabId,
            seed: serverSurfaceRef.current?.canvas() ?? null,
          });
      } else if (previewBridge) {
        const operation = desktopOverlay?.pictureInPicture
          ? previewBridge.pictureInPicture.close
          : previewBridge.pictureInPicture.open;
        await operation(runtimeTabId);
      }
    } catch (error) {
      toastManager.add({
        type: "error",
        title: serverTab ? gt`Unable to pop out preview` : gt`Unable to update popped-out preview`,
        description: thrownErrorMessage(error, m) ?? gt`An error occurred.`,
      });
    }
  };

  if (!snapshot) return null;
  const pdfUrl =
    snapshot.navStatus._tag === "Success"
      ? previewPdfAssetUrl(snapshot.navStatus.url, httpBaseUrl)
      : null;
  const loadFailed = snapshot.navStatus._tag === "LoadFailed" ? snapshot.navStatus : null;
  const poppedOut = serverTab ? serverPictureInPicture : Boolean(desktopOverlay?.pictureInPicture);
  const canPopOut = serverTab
    ? poppedOut || (pdfUrl === null && supportsServerPictureInPicture())
    : true;

  return (
    <MiniPlayerShell
      threadRef={hostRef}
      miniPlayer={miniPlayer}
      sourceSize={sourceSize}
      label={gt`Floating browser preview`}
      recording={recording}
      onOpenInPanel={foreign ? undefined : openInPanel}
      actions={
        canPopOut ? (
          <SharedTooltipTrigger
            render={
              <Button
                variant={poppedOut ? "secondary" : "ghost"}
                size="icon-sm"
                aria-label={
                  poppedOut ? gt`Close popped-out preview` : gt`Pop preview into separate window`
                }
                disabled={!serverTab && !desktopOverlay?.hasWebContents}
                onPointerDown={(event) => event.stopPropagation()}
                onClick={toggleNativePictureInPicture}
              />
            }
            label={poppedOut ? gt`Close separate window` : gt`Pop into separate window`}
          >
            <PictureInPicture2 />
          </SharedTooltipTrigger>
        ) : null
      }
    >
      {(frame) =>
        serverTab ? (
          <div
            className="pointer-events-auto absolute inset-0 overflow-hidden rounded-[inherit]"
            style={{ zIndex: PREVIEW_MINI_PLAYER_WEBVIEW_Z_INDEX }}
          >
            <ServerBrowserSurface
              ref={serverSurfaceRef}
              environmentId={threadRef.environmentId}
              threadId={threadRef.threadId}
              tabId={tabId}
              pdfUrl={pdfUrl}
              visible
              followSize={false}
              controlPosition="bottom"
              onViewport={(viewport) =>
                useStreamedSourceSize.setState(
                  (state) =>
                    state?.key === viewportKey &&
                    state.viewport.width === viewport.width &&
                    state.viewport.height === viewport.height
                      ? state
                      : { key: viewportKey, viewport },
                  true,
                )
              }
              onControlBarHeight={(height) => useControlBarHeight.setState(height, true)}
              onPopup={(popupTabId) =>
                foreign
                  ? whenPreviewTabKnown(threadRef, popupTabId, () =>
                      usePreviewMiniPlayerStore
                        .getState()
                        .open(hostRef, browserMiniPlayerSource(popupTabId, threadRef.threadId)),
                    )
                  : showPreviewPopup(threadRef, popupTabId, "floating")
              }
              className="size-full"
            />
          </div>
        ) : (
          <>
            <BrowserSurfaceSlot
              tabId={runtimeTabId}
              visible={Boolean(desktopOverlay?.hasWebContents) && !loadFailed}
              cornerRadius={PREVIEW_MINI_PLAYER_CORNER_RADIUS}
              zIndex={PREVIEW_MINI_PLAYER_WEBVIEW_Z_INDEX}
              fitSourceContent
              layoutVersion={`${frame.x}:${frame.y}`}
              className="absolute inset-0"
            />
            {loadFailed ? (
              <div className="pointer-events-auto absolute inset-0 z-[48] overflow-hidden rounded-[inherit]">
                <PreviewUnreachable
                  url={loadFailed.url}
                  code={loadFailed.code}
                  description={loadFailed.description}
                  onReload={() => void previewBridge?.refresh(runtimeTabId)}
                />
              </div>
            ) : !desktopOverlay?.hasWebContents ? (
              <div className="pointer-events-none absolute inset-0 z-[49] flex items-center justify-center rounded-[inherit] bg-muted text-xs text-muted-foreground">
                <T>Reconnecting preview…</T>
              </div>
            ) : null}
          </>
        )
      }
    </MiniPlayerShell>
  );
}

function DeviceMiniPlayer({
  threadRef,
  source,
  miniPlayer,
}: Props & { readonly source: Extract<PreviewMiniPlayerSource, { kind: "device" }> }) {
  const gt = useGT();
  const { state: deviceState } = useDeviceState(threadRef.environmentId);
  const viewId = miniPlayerDeviceViewId(threadRef, source);
  const screen = useAtomValue(deviceStreamScreenAtom(viewId));
  const sourceSize = resolveDeviceMiniPlayerSourceSize(source.platform, screen);
  const device = deviceState.devices.find(
    (entry) => entry.hostId === source.hostId && entry.id === source.deviceId,
  );
  const host = deviceState.hosts.find((entry) => entry.id === source.hostId);
  const hostLabel = host?.label ?? gt`Device host`;
  const cornerRadius = (player: PreviewMiniPlayerSize) =>
    resolveDeviceMiniPlayerCornerRadius(source.platform, player);

  const openInPanel = () => {
    usePreviewMiniPlayerStore.getState().close(threadRef);
    useRightPanelStore.getState().openDevice(threadRef, {
      hostId: source.hostId,
      deviceId: source.deviceId,
      platform: source.platform,
      name: source.name,
    });
  };

  return (
    <MiniPlayerShell
      threadRef={threadRef}
      miniPlayer={miniPlayer}
      sourceSize={sourceSize}
      label={gt`Floating device preview`}
      onOpenInPanel={openInPanel}
      cornerRadius={cornerRadius}
    >
      {() => (
        <div
          className="pointer-events-auto absolute inset-0 overflow-hidden rounded-[inherit]"
          style={{ zIndex: PREVIEW_MINI_PLAYER_WEBVIEW_Z_INDEX }}
        >
          <DeviceStreamView
            environmentId={threadRef.environmentId}
            platform={source.platform}
            deviceId={source.deviceId}
            hostId={source.hostId}
            deviceName={device?.name ?? source.name}
            deviceDescription={`${hostLabel} · ${device?.version ?? source.platform}`}
            visible
            viewId={viewId}
            serveSimOnly={host?.kind === "simlock"}
          />
        </div>
      )}
    </MiniPlayerShell>
  );
}

/** Match native clipping and DOM radii to align their separately composited edges. */
function MiniPlayerShell({
  threadRef,
  miniPlayer,
  sourceSize,
  label,
  onOpenInPanel,
  actions,
  recording = false,
  cornerRadius = frameCornerRadius,
  children,
}: {
  readonly threadRef: ScopedThreadRef;
  readonly miniPlayer: PreviewMiniPlayerState;
  readonly sourceSize: PreviewMiniPlayerSourceSize;
  readonly label: string;
  /** Absent for another thread's browser, which the host's panel cannot hold. */
  readonly onOpenInPanel: (() => void) | undefined;
  readonly actions?: ReactNode;
  readonly recording?: boolean;
  readonly cornerRadius?: (frame: PreviewMiniPlayerSize) => number;
  readonly children: (frame: PreviewMiniPlayerFrame) => ReactNode;
}) {
  const gt = useGT();
  const canvas = useChatCanvas();
  const gestureRef = useRef<PreviewMiniPlayerGesture | null>(null);
  const captureRef = useRef<HTMLElement | null>(null);
  const container = canvas?.container ?? null;
  const sourceKey = previewMiniPlayerSourceKey(miniPlayer.source);
  const heldSourceKey = streamedSourceKey(threadRef, sourceKey);
  const frame = canvas?.previewKey === sourceKey ? canvas.layout.frame : null;

  const radius = PREVIEW_MINI_PLAYER_CORNER_RADIUS;
  const contentRadius = frame ? cornerRadius(frame) : radius;
  const presetLabels: Record<PreviewMiniPlayerPreset, readonly [string, string]> = {
    small: [gt`S`, gt`Small`],
    medium: [gt`M`, gt`Medium`],
    large: [gt`L`, gt`Large`],
  };
  const presetWidths = PRESETS.map(
    (preset) => [preset, previewMiniPlayerPresetWidth(sourceSize, preset)] as const,
  );
  const currentWidth = miniPlayer.width ?? previewMiniPlayerPresetWidth(sourceSize, "small");
  const activePreset = presetWidths.find(([, width]) => width === currentWidth)?.[0];

  const close = () => {
    usePreviewMiniPlayerStore.getState().close(threadRef);
  };

  const applyPreset = (preset: PreviewMiniPlayerPreset) => {
    const width = presetWidths.find(([candidate]) => candidate === preset)?.[1];
    if (width !== undefined) {
      usePreviewMiniPlayerStore.getState().resize(threadRef, sourceKey, width);
    }
  };

  /** Every way a gesture stops comes through here; returns the gesture it ended. */
  const finishGesture = () => {
    const gesture = gestureRef.current;
    if (!gesture) return null;
    gestureRef.current = null;
    const handle = captureRef.current;
    captureRef.current = null;
    if (handle?.hasPointerCapture(gesture.pointerId)) {
      handle.releasePointerCapture(gesture.pointerId);
    }
    if (gesture.direction === null) return gesture;
    useHeldSourceSize.setState((state) => (state?.key === heldSourceKey ? null : state), true);
    const settled =
      frame && container
        ? settlePreviewMiniPlayerResize({
            frame,
            direction: gesture.direction,
            held: gesture.source,
            source: sourceSize,
            container,
          })
        : null;
    if (settled) {
      usePreviewMiniPlayerStore
        .getState()
        .resize(threadRef, sourceKey, settled.width, { x: settled.x, y: settled.y });
    }
    return gesture;
  };
  // The player's own window: a thread pop-out is another one.
  const view = useOwnerWindow();
  const endInterruptedGesture = useEffectEvent(() => {
    finishGesture();
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window blur ends a gesture whose release went to another window, and unmount ends one in progress
  useEffect(() => {
    view.addEventListener("blur", endInterruptedGesture);
    return () => {
      view.removeEventListener("blur", endInterruptedGesture);
      useHeldSourceSize.setState((state) => (state?.key === heldSourceKey ? null : state), true);
    };
  }, [heldSourceKey, view]);

  const beginGesture = (
    event: ReactPointerEvent<HTMLElement>,
    direction: BrowserViewportResizeDirection | null,
  ) => {
    if (event.button !== 0 || !frame) return;
    finishGesture();
    gestureRef.current = {
      pointerId: event.pointerId,
      pointerType: event.pointerType,
      pointerX: event.clientX,
      pointerY: event.clientY,
      frame,
      direction,
      source: sourceSize,
      moved: false,
    };
    captureRef.current = event.currentTarget;
    if (direction !== null) {
      useHeldSourceSize.setState({ key: heldSourceKey, source: sourceSize }, true);
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
    event.stopPropagation();
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = gestureRef.current;
    if (!gesture || !container) return;
    const step = stepPreviewMiniPlayerGesture(gesture, event, container);
    if (step.kind === "ignore") return;
    if (step.kind === "end") {
      finishGesture();
      return;
    }
    if (!gesture.moved) gestureRef.current = { ...gesture, moved: true };
    const store = usePreviewMiniPlayerStore.getState();
    if (step.kind === "move") {
      store.move(threadRef, sourceKey, step.position);
      return;
    }
    store.resize(threadRef, sourceKey, step.frame.width, { x: step.frame.x, y: step.frame.y });
  };

  const endGesture = (event: ReactPointerEvent<HTMLElement>) => {
    if (gestureRef.current?.pointerId !== event.pointerId) return;
    finishGesture();
  };

  // Capture can go without a release or cancel: the handle is replaced, or the platform takes it.
  const handleLostCapture = (event: ReactPointerEvent<HTMLElement>) => {
    if (
      gestureRef.current?.pointerId === event.pointerId &&
      captureRef.current === event.currentTarget
    ) {
      finishGesture();
    }
  };

  const gestureHandlers = {
    onPointerMove: handlePointerMove,
    onPointerUp: endGesture,
    onPointerCancel: endGesture,
    onLostPointerCapture: handleLostCapture,
  };
  const stopGesture = (event: ReactPointerEvent) => event.stopPropagation();

  return (
    <div className="pointer-events-none absolute inset-0">
      {frame ? (
        <section
          aria-label={label}
          data-preview-mini-player={sourceKey}
          className="pointer-events-none absolute select-none"
          style={{
            left: frame.x,
            top: frame.y,
            width: frame.width,
            height: frame.height,
            borderRadius: `${radius}px ${radius}px ${contentRadius}px ${contentRadius}px`,
          }}
        >
          <div className="absolute inset-0 z-[47] rounded-[inherit] bg-popover shadow-2xl/35" />
          <div
            className="@container/mini-player pointer-events-auto absolute inset-x-0 top-0 z-[49] flex cursor-grab touch-none items-center gap-1 border-b border-border/60 px-1 active:cursor-grabbing"
            style={{ height: PREVIEW_MINI_PLAYER_TITLE_BAR_HEIGHT }}
            onPointerDown={(event) => beginGesture(event, null)}
            {...gestureHandlers}
          >
            {recording ? (
              <span
                role="status"
                aria-label={gt`Recording preview`}
                className="ms-1.5 size-2 shrink-0 rounded-full bg-destructive motion-safe:animate-status-pulse"
              />
            ) : null}
            <ToggleGroup
              aria-label={gt`Floating preview size`}
              className="cursor-default @max-[13rem]/mini-player:hidden"
              value={activePreset ? [activePreset] : []}
              onPointerDown={stopGesture}
              onValueChange={(next) => {
                const preset = next[0];
                if (isPreset(preset)) applyPreset(preset);
              }}
            >
              {PRESETS.map((preset) => (
                <SharedTooltipTrigger
                  key={preset}
                  render={<Toggle value={preset} aria-label={presetLabels[preset][1]} />}
                  label={presetLabels[preset][1]}
                >
                  {presetLabels[preset][0]}
                </SharedTooltipTrigger>
              ))}
            </ToggleGroup>
            <div
              className="ms-auto flex cursor-default items-center gap-0.5"
              onPointerDown={stopGesture}
            >
              {onOpenInPanel ? (
                <SharedTooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={gt`Open preview in right panel`}
                      onClick={onOpenInPanel}
                    />
                  }
                  label={<T>Open in right panel</T>}
                >
                  <PanelRightIcon />
                </SharedTooltipTrigger>
              ) : null}
              {actions}
              <SharedTooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={gt`Close floating preview`}
                    onClick={close}
                  />
                }
                label={<T>Close floating preview</T>}
              >
                <XIcon />
              </SharedTooltipTrigger>
            </div>
          </div>
          <div
            className="absolute inset-x-0 bottom-0"
            style={{
              top: PREVIEW_MINI_PLAYER_TITLE_BAR_HEIGHT,
              borderRadius: `0 0 ${contentRadius}px ${contentRadius}px`,
            }}
          >
            {children(frame)}
          </div>
          <div className="pointer-events-none absolute inset-0 z-[49] rounded-[inherit] ring-1 ring-inset ring-border/80" />
          {RESIZE_HANDLES.map(({ direction, className }) => (
            <div
              key={direction}
              role="presentation"
              data-preview-mini-player-resize={direction}
              className={cn("pointer-events-auto absolute z-[49] touch-none", className)}
              onPointerDown={(event) => beginGesture(event, direction)}
              {...gestureHandlers}
            />
          ))}
        </section>
      ) : null}
    </div>
  );
}
