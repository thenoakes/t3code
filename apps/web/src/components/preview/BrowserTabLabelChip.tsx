import type { BrowserTabLabel, BrowserTabLabelColor } from "~/browser/browserTabLabel";
import { cn } from "~/lib/utils";

// Full class names, so Tailwind sees each one.
const CHIP_COLORS: Record<BrowserTabLabelColor, string> = {
  blue: "bg-blue-500/15 text-blue-700 ring-blue-500/30 dark:text-blue-300",
  green: "bg-green-500/15 text-green-700 ring-green-500/30 dark:text-green-300",
  yellow: "bg-yellow-400/20 text-yellow-800 ring-yellow-500/35 dark:text-yellow-200",
  orange: "bg-orange-500/15 text-orange-700 ring-orange-500/30 dark:text-orange-300",
  red: "bg-red-500/15 text-red-700 ring-red-500/30 dark:text-red-300",
  pink: "bg-pink-500/15 text-pink-700 ring-pink-500/30 dark:text-pink-300",
  purple: "bg-purple-500/15 text-purple-700 ring-purple-500/30 dark:text-purple-300",
  grey: "bg-muted text-muted-foreground ring-border",
};

/** A browser tab's user-given label, shown wherever the tab is named. */
export function BrowserTabLabelChip(props: { readonly label: BrowserTabLabel }) {
  return (
    <span
      className={cn(
        "inline-flex h-4 max-w-24 shrink-0 items-center rounded-sm px-1 text-3xs leading-none font-medium ring-1 ring-inset",
        CHIP_COLORS[props.label.color],
      )}
    >
      <span className="truncate">{props.label.text}</span>
    </span>
  );
}
