// Fork: a hub server's tile, its letters on its own hue, wherever Nexus shows the server.
import type { CSSProperties } from "react";

import { cn } from "~/lib/utils";

import type { ResolvedServerMark } from "./serverHub.logic";

export type ServerTone = "ready" | "busy" | "failed" | "idle";

export const TONE_FILL: Record<ServerTone, string> = {
  ready: "bg-success",
  busy: "bg-warning",
  failed: "bg-destructive",
  idle: "bg-muted-foreground/40",
};

/** Hues come from settings, so the tile's colours are computed rather than theme tokens. */
export const markStyle = (hue: number): CSSProperties => ({
  backgroundColor: `oklch(0.66 0.15 ${hue} / 0.16)`,
  color: `color-mix(in srgb, oklch(0.62 0.16 ${hue}) 75%, var(--color-foreground))`,
  boxShadow: `inset 0 0 0 1px oklch(0.66 0.15 ${hue} / 0.3)`,
});

/** With a tone, a status dot sits on the corner. */
export function ServerMark(props: {
  readonly mark: ResolvedServerMark;
  readonly tone?: ServerTone;
  readonly size?: "xs" | "sm" | "md" | "lg";
}) {
  const size = props.size ?? "md";
  return (
    <span
      aria-hidden
      style={markStyle(props.mark.hue)}
      className={cn(
        "relative grid shrink-0 place-items-center font-semibold",
        props.mark.letters.length > 2 ? "tracking-tighter" : "tracking-wide",
        size === "lg" && "size-12 rounded-xl text-base",
        size === "md" && "size-8 rounded-lg text-2xs",
        size === "sm" && "size-5.5 rounded-md text-3xs",
        size === "xs" && "size-4.5 rounded-sm text-4xs",
        props.tone === "idle" && "grayscale",
      )}
    >
      {props.mark.letters}
      {props.tone ? (
        <span
          className={cn(
            "absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-background",
            TONE_FILL[props.tone],
          )}
        />
      ) : null}
    </span>
  );
}
