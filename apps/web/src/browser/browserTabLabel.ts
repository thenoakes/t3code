export const BROWSER_TAB_LABEL_COLORS = [
  "blue",
  "green",
  "yellow",
  "orange",
  "red",
  "pink",
  "purple",
  "grey",
] as const;
export const BROWSER_TAB_LABEL_MAX_LENGTH = 16;

export type BrowserTabLabelColor = (typeof BROWSER_TAB_LABEL_COLORS)[number];

export interface BrowserTabLabel {
  readonly text: string;
  readonly color: BrowserTabLabelColor;
}

export const isBrowserTabLabelColor = (value: string): value is BrowserTabLabelColor =>
  (BROWSER_TAB_LABEL_COLORS as ReadonlyArray<string>).includes(value);

/** The first colour no other labelled tab uses, so new labels start out distinct. */
export function nextBrowserTabLabelColor(
  used: ReadonlyArray<BrowserTabLabelColor>,
): BrowserTabLabelColor {
  const taken = new Set(used);
  return (
    BROWSER_TAB_LABEL_COLORS.find((color) => color !== "grey" && !taken.has(color)) ??
    BROWSER_TAB_LABEL_COLORS[used.length % BROWSER_TAB_LABEL_COLORS.length]!
  );
}

const AGENT_TAB_LABEL: BrowserTabLabel = { text: "auto", color: "grey" };

interface LabelledSession {
  readonly tabId: string;
  readonly automationOwner?: string | undefined;
  readonly label?: string | undefined;
}

/**
 * The user's label for the tab, else `auto` for an agent's tab plus the agent's own label.
 * Agent labels are coloured by their order among the thread's tabs, so a pair stays distinct.
 */
export function shownBrowserTabLabels(
  label: BrowserTabLabel | undefined | null,
  session: LabelledSession | undefined | null,
  sessions: Readonly<Record<string, LabelledSession>>,
): ReadonlyArray<BrowserTabLabel> {
  if (label) return [label];
  if (!session) return [];
  const shown = session.automationOwner === undefined ? [] : [AGENT_TAB_LABEL];
  if (session.label === undefined) return shown;
  const agentLabels = [...new Set(Object.values(sessions).flatMap((other) => other.label ?? []))];
  const colors = BROWSER_TAB_LABEL_COLORS.filter((color) => color !== "grey");
  const color = colors[agentLabels.indexOf(session.label) % colors.length] ?? "blue";
  return [...shown, { text: session.label, color }];
}
