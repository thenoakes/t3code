// Fork: the floating preview's title bar, used in place of upstream's hover pill. Layout sums that
// make room for it are in previewMiniPlayerLayout.ts.
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { T, useGT } from "gt-react";
import { PanelRightIcon, XIcon } from "lucide-react";
import type { ComponentProps, PointerEvent as ReactPointerEvent, ReactNode } from "react";

import { Button } from "~/components/ui/button";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import {
  type PreviewMiniPlayerState,
  previewMiniPlayerSourceKey,
  usePreviewMiniPlayerStore,
} from "~/previewMiniPlayerStore";

import {
  PREVIEW_MINI_PLAYER_CORNER_RADIUS,
  PREVIEW_MINI_PLAYER_PRESET_BOXES,
  PREVIEW_MINI_PLAYER_TITLE_BAR_HEIGHT,
  type PreviewMiniPlayerPreset,
  type PreviewMiniPlayerSourceSize,
  previewMiniPlayerPresetWidth,
} from "./previewMiniPlayerLayout";

const PRESETS = Object.keys(
  PREVIEW_MINI_PLAYER_PRESET_BOXES,
) as ReadonlyArray<PreviewMiniPlayerPreset>;
const isPreset = (value: unknown): value is PreviewMiniPlayerPreset =>
  typeof value === "string" && value in PREVIEW_MINI_PLAYER_PRESET_BOXES;

/** The bar keeps the window's corners; the content below keeps its own, such as a phone's. */
export const miniPlayerTitleBarRadius = (contentRadius: number) =>
  `${PREVIEW_MINI_PLAYER_CORNER_RADIUS}px ${PREVIEW_MINI_PLAYER_CORNER_RADIUS}px ${contentRadius}px ${contentRadius}px`;

export function MiniPlayerTitleBarContent({
  radius,
  children,
}: {
  readonly radius: number;
  readonly children: ReactNode;
}) {
  return (
    <div
      className="absolute inset-x-0 bottom-0"
      style={{
        top: PREVIEW_MINI_PLAYER_TITLE_BAR_HEIGHT,
        borderRadius: `0 0 ${radius}px ${radius}px`,
      }}
    >
      {children}
    </div>
  );
}

const stopGesture = (event: ReactPointerEvent) => event.stopPropagation();

type DragHandlers = Required<
  Pick<
    ComponentProps<"div">,
    "onPointerDown" | "onPointerMove" | "onPointerUp" | "onPointerCancel" | "onLostPointerCapture"
  >
>;

export function MiniPlayerTitleBar({
  threadRef,
  miniPlayer,
  sourceSize,
  recording,
  actions,
  onOpenInPanel,
  onClose,
  ...dragHandlers
}: DragHandlers & {
  readonly threadRef: ScopedThreadRef;
  readonly miniPlayer: PreviewMiniPlayerState;
  readonly sourceSize: PreviewMiniPlayerSourceSize;
  readonly recording: boolean;
  readonly actions: ReactNode;
  readonly onOpenInPanel: (() => void) | undefined;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const presetLabels: Record<PreviewMiniPlayerPreset, readonly [string, string]> = {
    small: [gt`S`, gt`Small`],
    medium: [gt`M`, gt`Medium`],
    large: [gt`L`, gt`Large`],
  };
  const currentWidth = miniPlayer.width ?? previewMiniPlayerPresetWidth(sourceSize, "small");
  const activePreset = PRESETS.find(
    (preset) => previewMiniPlayerPresetWidth(sourceSize, preset) === currentWidth,
  );

  return (
    <>
      <div className="absolute inset-0 z-[47] rounded-[inherit] bg-popover" />
      <div
        className="@container/mini-player pointer-events-auto absolute inset-x-0 top-0 z-[49] flex cursor-grab touch-none items-center gap-1 border-b border-border/60 px-1 active:cursor-grabbing"
        style={{ height: PREVIEW_MINI_PLAYER_TITLE_BAR_HEIGHT }}
        {...dragHandlers}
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
            if (!isPreset(preset)) return;
            usePreviewMiniPlayerStore
              .getState()
              .resize(
                threadRef,
                previewMiniPlayerSourceKey(miniPlayer.source),
                previewMiniPlayerPresetWidth(sourceSize, preset),
              );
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
                onClick={onClose}
              />
            }
            label={<T>Close floating preview</T>}
          >
            <XIcon />
          </SharedTooltipTrigger>
        </div>
      </div>
    </>
  );
}
