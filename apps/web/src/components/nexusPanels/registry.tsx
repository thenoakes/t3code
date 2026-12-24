// Fork: Nexus's own right-panel tabs. Upstream's panel code reaches them only through this
// registry, so adding a tab touches this file and `nexusPanelKinds.ts`.
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { ServerSettings } from "@t3tools/contracts/settings";
import { msg, T } from "gt-react";
import {
  BrushCleaningIcon,
  CirclePlayIcon,
  GitGraphIcon,
  MonitorPlayIcon,
  type LucideIcon,
} from "lucide-react";
import { lazy, Suspense, type ComponentType } from "react";

import type { NexusPanelKind } from "../../nexusPanelKinds";
import { serverEnvironment } from "../../state/server";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";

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
  /** The optional feature that offers this tab; absent means always offered. */
  readonly feature?: keyof typeof NEXUS_FEATURE_SETTINGS;
}

/** Settings → Nexus tools: the server setting that turns each feature on. */
const NEXUS_FEATURE_SETTINGS = { serverHub: "serverHubEnabled" } as const satisfies Record<
  string,
  keyof ServerSettings
>;

const GitGraphPanel = lazy(() =>
  import("../gitGraph/GitGraphPanel").then((module) => ({ default: module.GitGraphPanel })),
);

const GithubPanel = lazy(() =>
  import("../githubRuns/GithubPanel").then((module) => ({ default: module.GithubPanel })),
);

const RepoCleanupPanel = lazy(() =>
  import("../repoCleanup/RepoCleanupPanel").then((module) => ({
    default: module.RepoCleanupPanel,
  })),
);

const ServerHubPanel = lazy(() =>
  import("../serverHub/ServerHubPanel").then((module) => ({ default: module.ServerHubPanel })),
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
  github: {
    kind: "github",
    label: msg("GitHub"),
    icon: CirclePlayIcon,
    shortcut: "I",
    paletteSearchTerms: ["github", "actions", "workflows", "runs", "ci", "deploy", "release"],
    Content: GithubPanel,
  },
  "dev-clients": {
    kind: "dev-clients",
    label: msg("Dev clients"),
    icon: MonitorPlayIcon,
    shortcut: "H",
    paletteSearchTerms: ["dev", "clients", "servers", "hub", "run", "start", "preview"],
    Content: ServerHubPanel,
    feature: "serverHub",
  },
  cleanup: {
    kind: "cleanup",
    label: msg("Cleanup"),
    icon: BrushCleaningIcon,
    shortcut: "C",
    paletteSearchTerms: ["cleanup", "worktrees", "branches", "disk", "space", "prune", "merged"],
    Content: RepoCleanupPanel,
  },
};

const NEXUS_PANEL_LIST = Object.values(NEXUS_PANELS);

/** The tabs offered for an environment: those of an optional feature only while it is on there. */
export function useNexusPanelList(environmentId: EnvironmentId | null) {
  const settings = useAtomValue(serverEnvironment.configValueAtom(environmentId))?.settings;
  return NEXUS_PANEL_LIST.filter(
    (panel) =>
      panel.feature === undefined || settings?.[NEXUS_FEATURE_SETTINGS[panel.feature]] === true,
  );
}

/**
 * A Nexus tab's content; it needs the thread's folder, so it shows nothing without one. While the
 * thread's worktree is still being made it waits, so nothing acts on the project folder instead.
 */
export function NexusPanelContent(
  props: Omit<NexusPanelProps, "cwd"> & {
    readonly kind: NexusPanelKind;
    readonly cwd: string | undefined;
    readonly worktreePending: boolean;
  },
) {
  const { Content } = NEXUS_PANELS[props.kind];
  if (props.worktreePending) return <WorktreePending />;
  if (!props.cwd) return null;
  return (
    <Suspense fallback={null}>
      <Content environmentId={props.environmentId} threadRef={props.threadRef} cwd={props.cwd} />
    </Suspense>
  );
}

function WorktreePending() {
  return (
    <Empty size="compact">
      <EmptyHeader>
        <EmptyTitle>
          <T>Waiting for this thread's worktree</T>
        </EmptyTitle>
        <EmptyDescription>
          <T>This tab opens once the worktree is ready.</T>
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
