// Fork: the Breakpoints optional feature. Mobile-first CSS breakpoints, each starting at its
// minimum width, offered as one-click viewport widths in the browser.
import * as Schema from "effect/Schema";
import { TrimmedNonEmptyString } from "./baseSchemas.ts";

export const BrowserBreakpointName = TrimmedNonEmptyString.check(Schema.isMaxLength(12));

export const BrowserBreakpoint = Schema.Struct({
  name: BrowserBreakpointName,
  minWidth: Schema.Int.check(Schema.isBetween({ minimum: 2, maximum: 8192 })),
});
export type BrowserBreakpoint = typeof BrowserBreakpoint.Type;

export const BROWSER_BREAKPOINTS_MAX_COUNT = 12;

export const BrowserBreakpoints = Schema.Array(BrowserBreakpoint).check(
  Schema.isMaxLength(BROWSER_BREAKPOINTS_MAX_COUNT),
);

/** Tailwind CSS's defaults. */
export const DEFAULT_BROWSER_BREAKPOINTS: ReadonlyArray<BrowserBreakpoint> = [
  { name: "sm", minWidth: 640 },
  { name: "md", minWidth: 768 },
  { name: "lg", minWidth: 1024 },
  { name: "xl", minWidth: 1280 },
  { name: "2xl", minWidth: 1536 },
];
