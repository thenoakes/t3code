import { useGT } from "gt-react";
import {
  useRef,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { useGitGraphViewStore } from "../gitGraphViewStore";

const DETAILS_MIN_HEIGHT = 120;
const LIST_MIN_HEIGHT = 96;

/** The commit details below the list, with a divider that resizes it for every commit alike. */
export function DetailsPane(props: {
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
