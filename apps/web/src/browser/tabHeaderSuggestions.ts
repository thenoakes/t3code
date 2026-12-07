// Fork: the Tab headers optional feature. Values offered when setting a tab header, matched by
// header name so any panel that knows good values for a header can offer them.
import { useSyncExternalStore } from "react";

export interface HeaderValueSuggestion {
  readonly value: string;
  /** Where the value came from, such as a panel's name; shown beside it. */
  readonly source?: string;
}

export interface HeaderValueSource {
  readonly id: string;
  readonly label: string;
  readonly suggest: (headerName: string) => ReadonlyArray<string>;
}

export interface HeaderValueGroup {
  readonly id: string;
  readonly label: string;
  readonly values: ReadonlyArray<HeaderValueSuggestion>;
}

const RECENTS_KEY = "nexus:tab-header-recents";
const RECENTS_LIMIT = 6;

type Recents = Readonly<Record<string, ReadonlyArray<HeaderValueSuggestion>>>;

const sources = new Map<string, HeaderValueSource>();
const listeners = new Set<() => void>();
let version = 0;

const notify = () => {
  version += 1;
  for (const listener of listeners) listener();
};

const keyOf = (headerName: string) => headerName.toLowerCase();

const isSuggestion = (value: unknown): value is HeaderValueSuggestion =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { value?: unknown }).value === "string" &&
  ["string", "undefined"].includes(typeof (value as { source?: unknown }).source);

function readRecents(): Recents {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(RECENTS_KEY) ?? "{}");
    if (typeof stored !== "object" || stored === null) return {};
    return Object.fromEntries(
      Object.entries(stored).map(([name, values]) => [
        name,
        Array.isArray(values) ? values.filter(isSuggestion).slice(0, RECENTS_LIMIT) : [],
      ]),
    );
  } catch {
    return {};
  }
}

/** Remembers a value set on a tab, or applied elsewhere, as a recent value for the header. */
export function rememberHeaderValue(headerName: string, value: string, source?: string): void {
  const recents = readRecents();
  const key = keyOf(headerName);
  const entry = source === undefined ? { value } : { value, source };
  const next = [entry, ...(recents[key] ?? []).filter((recent) => recent.value !== value)];
  try {
    localStorage.setItem(
      RECENTS_KEY,
      JSON.stringify({ ...recents, [key]: next.slice(0, RECENTS_LIMIT) }),
    );
  } catch {}
  notify();
}

/**
 * Offers a source's values for headers it knows; returns the unregister function.
 * @public
 */
export function registerHeaderValueSource(source: HeaderValueSource): () => void {
  sources.set(source.id, source);
  notify();
  return () => {
    if (sources.get(source.id) !== source) return;
    sources.delete(source.id);
    notify();
  };
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Recent values first, then values the thread's other tabs use, then registered sources. */
function headerValueGroups(
  headerName: string,
  otherTabValues: ReadonlyArray<string>,
  labels: { readonly recent: string; readonly otherTabs: string },
): ReadonlyArray<HeaderValueGroup> {
  const seen = new Set<string>();
  const fresh = (values: ReadonlyArray<HeaderValueSuggestion>) =>
    values.filter((suggestion) => {
      if (seen.has(suggestion.value)) return false;
      seen.add(suggestion.value);
      return true;
    });
  const groups: Array<HeaderValueGroup> = [
    { id: "recent", label: labels.recent, values: fresh(readRecents()[keyOf(headerName)] ?? []) },
    {
      id: "other-tabs",
      label: labels.otherTabs,
      values: fresh(otherTabValues.map((value) => ({ value }))),
    },
    ...[...sources.values()].map((source) => ({
      id: source.id,
      label: source.label,
      values: fresh(source.suggest(headerName).map((value) => ({ value }))),
    })),
  ];
  return groups.filter((group) => group.values.length > 0);
}

/** `headerValueGroups`, updated when a value is remembered or a source registers. */
export function useHeaderValueSuggestions(
  headerName: string,
  otherTabValues: ReadonlyArray<string>,
  labels: { readonly recent: string; readonly otherTabs: string },
): ReadonlyArray<HeaderValueGroup> {
  useSyncExternalStore(subscribe, () => version);
  return headerValueGroups(headerName, otherTabValues, labels);
}
