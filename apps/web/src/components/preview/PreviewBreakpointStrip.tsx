// Fork: the Breakpoints optional feature's strip of one-click viewport widths.
import type { BrowserBreakpoint } from "@t3tools/contracts/browserBreakpoints";
import type { PreviewViewportSetting } from "@t3tools/contracts/preview";
import { useGT } from "gt-react";
import { Fragment } from "react";

import { Button } from "~/components/ui/button";

/** One button either side of each breakpoint: just below it, and where it starts. */
export function PreviewBreakpointStrip(props: {
  readonly breakpoints: ReadonlyArray<BrowserBreakpoint>;
  readonly viewport: PreviewViewportSetting | undefined;
  readonly onPickWidth: (width: number) => void;
}) {
  const gt = useGT();
  const breakpoints = props.breakpoints.toSorted((a, b) => a.minWidth - b.minWidth);
  const width =
    props.viewport === undefined || props.viewport._tag === "fill" ? null : props.viewport.width;
  const current =
    width === null
      ? null
      : (breakpoints.findLast((breakpoint) => width >= breakpoint.minWidth)?.name ??
        gt({ context: "below the narrowest CSS breakpoint" })`base`);
  const widthButton = (value: number) => (
    <Button
      key={value}
      variant={value === width ? "secondary" : "ghost"}
      size="micro"
      type="button"
      aria-pressed={value === width}
      onClick={() => props.onPickWidth(value)}
    >
      {value}
    </Button>
  );
  return (
    <div className="flex h-7 shrink-0 items-center gap-1 overflow-x-auto border-b border-border/60 px-2 text-2xs text-muted-foreground">
      <span className="mr-1 shrink-0 tabular-nums">
        {current === null
          ? gt`Fill`
          : gt({
              context: "viewport width in pixels, then its CSS breakpoint",
            })`${{ width }}px · ${{ current }}`}
      </span>
      {breakpoints.map((breakpoint) => (
        <Fragment key={breakpoint.name}>
          <span className="ml-1 h-4 w-px shrink-0 bg-border" aria-hidden />
          {widthButton(breakpoint.minWidth - 1)}
          <span className="shrink-0 font-medium text-foreground">{breakpoint.name}</span>
          {widthButton(breakpoint.minWidth)}
        </Fragment>
      ))}
    </div>
  );
}
