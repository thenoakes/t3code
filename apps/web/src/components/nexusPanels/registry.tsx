// Fork: Nexus's own right-panel tabs. Upstream's panel code reaches them only through this
// registry, so adding a tab touches this file and `nexusPanelKinds.ts`.
import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { msg } from "gt-react";
import { GitGraphIcon, type LucideIcon } from "lucide-react";
import { lazy, Suspense, type ComponentType } from "react";

import type { NexusPanelKind } from "../../nexusPanelKinds";

export interface NexusPanelProps {
  readonly environmentId: EnvironmentId;
  readonly threadRef: ScopedThreadRef;
  /** The thread's worktree, or its project folder. */
  readonly cwd: string;
}

export interface NexusPanelDefinition {
  readonly kind: NexusPanelKind;
  readonly label: string;
  readonly icon: LucideIcon;
  /** The key that adds it from the new-tab menu. */
  readonly shortcut: string;
  readonly paletteSearchTerms: ReadonlyArray<string>;
  readonly Content: ComponentType<NexusPanelProps>;
}

const GitGraphPanel = lazy(() =>
  import("../gitGraph/GitGraphPanel").then((module) => ({ default: module.GitGraphPanel })),
);

export const NEXUS_PANELS: Readonly<Record<NexusPanelKind, NexusPanelDefinition>> = {
  "git-graph": {
    kind: "git-graph",
    label: msg("Git graph"),
    icon: GitGraphIcon,
    shortcut: "G",
    paletteSearchTerms: ["git", "graph", "history", "log", "commits", "branches"],
    Content: GitGraphPanel,
  },
};

export const NEXUS_PANEL_LIST = Object.values(NEXUS_PANELS);

/** A Nexus tab's content; it needs the thread's folder, so it shows nothing without one. */
export function NexusPanelContent(
  props: Omit<NexusPanelProps, "cwd"> & {
    readonly kind: NexusPanelKind;
    readonly cwd: string | undefined;
  },
) {
  const { Content } = NEXUS_PANELS[props.kind];
  if (!props.cwd) return null;
  return (
    <Suspense fallback={null}>
      <Content environmentId={props.environmentId} threadRef={props.threadRef} cwd={props.cwd} />
    </Suspense>
  );
}
