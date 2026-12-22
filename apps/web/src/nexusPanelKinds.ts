// Fork: Nexus's own right-panel tabs. Each is a singleton surface whose id is its kind; what it
// shows and how it is offered lives in `components/nexusPanels/registry.tsx`.
export const NEXUS_PANEL_KINDS = ["git-graph", "github", "dev-clients", "cleanup"] as const;
export type NexusPanelKind = (typeof NEXUS_PANEL_KINDS)[number];

export type NexusPanelSurface = { id: NexusPanelKind; kind: NexusPanelKind };

export const isNexusPanelKind = (kind: unknown): kind is NexusPanelKind =>
  (NEXUS_PANEL_KINDS as ReadonlyArray<unknown>).includes(kind);

export const isNexusPanelSurface = <S extends { kind: string }>(
  surface: S,
): surface is Extract<S, NexusPanelSurface> => isNexusPanelKind(surface.kind);
