// Fork: Nexus code navigation. Asks the environment's language servers where a symbol is
// defined or used, and opens the answer in the File tab.
import { useAtomValue } from "@effect/atom-react";
import {
  languageServerForPath,
  type LanguageServerLocation,
  type LanguageServerLocations,
} from "@t3tools/contracts/languageServer";
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { workspaceRelativeFilePath } from "@t3tools/shared/path";
import { useGT } from "gt-react";

import { contextMenuSourceOf } from "../../contextMenuSource";
import { useOpenInPreferredEditor } from "../../editorPreferences";
import { readLocalApi } from "../../localApi";
import { useRightPanelStore } from "../../rightPanelStore";
import { languageServerEnvironment } from "../../state/languageServer";
import { serverEnvironment } from "../../state/server";
import { useAtomCommand } from "../../state/use-atom-command";
import { toastManager } from "../ui/toast";
import { codeLocationMenuItems } from "./codeNavigation.logic";

export type CodeNavigationKind = "definition" | "references";

export interface CodeNavigationQuery {
  /** Relative to `root`. */
  readonly path: string;
  /** Where the lookup runs, when the file is in the repository but outside the workspace. */
  readonly root?: string;
  /** 1-based, as code views number lines. */
  readonly lineNumber: number;
  readonly character: number;
  /**
   * The file as shown, when the workspace's copy may differ. A loader fetches it on demand and
   * gives null when it can't, which skips the lookup rather than ask about the wrong text.
   */
  readonly content?: string | (() => Promise<string | null>);
}

export type CodeNavigationLookup =
  | { readonly _tag: "Found"; readonly value: LanguageServerLocations }
  | { readonly _tag: "Failed"; readonly error: unknown };

type MenuEvent = Pick<MouseEvent, "clientX" | "clientY" | "type" | "button" | "detail">;

export function useCodeNavigation(scope: {
  readonly environmentId: EnvironmentId | null;
  readonly threadRef: ScopedThreadRef | null;
  readonly cwd: string | undefined;
}) {
  const gt = useGT();
  const config = useAtomValue(serverEnvironment.configValueAtom(scope.environmentId));
  const servers = config?.settings.codeNavigationEnabled ? config.settings.languageServers : [];
  const definition = useAtomCommand(languageServerEnvironment.definition, {
    reportFailure: false,
  });
  const references = useAtomCommand(languageServerEnvironment.references, {
    reportFailure: false,
  });
  const { environmentId, threadRef, cwd } = scope;
  const enabled =
    environmentId !== null && cwd !== undefined && servers.some((server) => server.enabled);
  const openInPreferredEditor = useOpenInPreferredEditor(
    environmentId,
    config?.availableEditors ?? [],
  );

  /**
   * Workspace files open editable; any other file opens read-only by its absolute path. Without a
   * thread, as on the pull requests page, there is no File tab, so the editor opens it instead.
   */
  const open = (location: LanguageServerLocation) => {
    const line = location.range.start.line + 1;
    if (threadRef) {
      useRightPanelStore
        .getState()
        .openFile(threadRef, location.relativePath ?? location.path, line);
      return;
    }
    void openInPreferredEditor(`${location.path}:${line}`).then((result) => {
      if (result._tag === "Success" || isAtomCommandInterrupted(result)) return;
      const error = squashAtomCommandFailure(result);
      toastManager.add({
        type: "error",
        title: gt`Couldn't open the file in your editor`,
        description: error instanceof Error ? error.message : String(error),
      });
    });
  };

  const showLocations = async (
    kind: CodeNavigationKind,
    result: LanguageServerLocations,
    event: MenuEvent,
  ) => {
    const { locations } = result;
    const [only] = locations;
    if (kind === "definition" && locations.length === 1 && only) {
      open(only);
      return;
    }
    const api = readLocalApi();
    if (!api) return;
    const header: ContextMenuItem = {
      id: "header",
      header: true,
      label:
        kind === "definition"
          ? gt`Definitions`
          : result.truncated
            ? gt`First ${{ count: locations.length }} references`
            : gt`References: ${{ count: locations.length }}`,
    };
    const clicked = await api.contextMenu.show(
      [header, ...codeLocationMenuItems(locations)],
      { x: event.clientX, y: event.clientY },
      contextMenuSourceOf(event),
    );
    const location = clicked === null ? undefined : locations[Number(clicked)];
    if (location) open(location);
  };

  /** Asks the language server without showing anything; null when interrupted or disabled. */
  const lookup = async (
    kind: CodeNavigationKind,
    query: CodeNavigationQuery,
  ): Promise<CodeNavigationLookup | null> => {
    if (!enabled || environmentId === null || cwd === undefined) return null;
    const root = query.root ?? cwd;
    const content = typeof query.content === "function" ? await query.content() : query.content;
    if (content === null) return null;
    const command = kind === "definition" ? definition : references;
    const result = await command({
      environmentId,
      input: {
        cwd: root,
        path: query.path,
        position: { line: query.lineNumber - 1, character: query.character },
        ...(content === undefined ? {} : { content }),
      },
    });
    if (result._tag !== "Success") {
      if (isAtomCommandInterrupted(result)) return null;
      return { _tag: "Failed", error: squashAtomCommandFailure(result) };
    }
    if (root === cwd) return { _tag: "Found", value: result.value };
    // Results relative to the lookup's root are rebased so workspace files open editable.
    const locations = result.value.locations.map(({ relativePath: _, ...location }) => {
      const relativePath = workspaceRelativeFilePath(location.path, cwd);
      return relativePath && relativePath !== "." ? { ...location, relativePath } : location;
    });
    return { _tag: "Found", value: { ...result.value, locations } };
  };

  /** Opens a lookup's answer: the File tab for one definition, otherwise a menu or a toast. */
  const present = async (
    kind: CodeNavigationKind,
    outcome: CodeNavigationLookup | null,
    event: MenuEvent,
  ) => {
    if (outcome === null) return;
    if (outcome._tag === "Failed") {
      toastManager.add({
        type: "error",
        title: kind === "definition" ? gt`Couldn't go to definition` : gt`Couldn't find references`,
        description: outcome.error instanceof Error ? outcome.error.message : String(outcome.error),
      });
      return;
    }
    if (outcome.value.locations.length === 0) {
      toastManager.add({
        type: "info",
        title: outcome.value.loading
          ? gt`The language server is still loading this project. Try again in a moment.`
          : kind === "definition"
            ? gt`No definition found`
            : gt`No references found`,
      });
      return;
    }
    await showLocations(kind, outcome.value, event);
  };

  const navigate = async (kind: CodeNavigationKind, query: CodeNavigationQuery, event: MenuEvent) =>
    present(kind, await lookup(kind, query), event);

  /** Offers both lookups for the symbol under a right-click. */
  const showMenu = async (query: CodeNavigationQuery, event: MenuEvent) => {
    const api = readLocalApi();
    if (!api) return;
    const clicked = await api.contextMenu.show<CodeNavigationKind>(
      [
        { id: "definition", label: gt`Go to definition` },
        { id: "references", label: gt`Find references` },
      ],
      { x: event.clientX, y: event.clientY },
      contextMenuSourceOf(event),
    );
    if (clicked) await navigate(clicked, query, event);
  };

  const explainOutside = () => {
    toastManager.add({ type: "info", title: gt`This file is outside the project` });
  };

  return {
    /** Whether a symbol in this file can be looked up. */
    handles: (path: string) => enabled && languageServerForPath(servers, path) !== undefined,
    enabled,
    lookup,
    present,
    navigate,
    showMenu,
    explainOutside,
  };
}
