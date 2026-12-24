// Fork: Nexus code navigation in the File tab.
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { isHostPath, workspaceRelativeFilePath } from "@t3tools/shared/path";

import { mayNameSymbol } from "./codeNavigation.logic";
import { useCodeNavigation } from "./useCodeNavigation";
import { type CodeToken, type TokenQuery, useTokenCodeNavigation } from "./useTokenCodeNavigation";

export function useFileCodeNavigation(scope: {
  readonly environmentId: EnvironmentId | null;
  readonly threadRef: ScopedThreadRef | null;
  readonly cwd: string | undefined;
  readonly repositoryRoot: string | undefined;
  /** Relative to the workspace, or a host path for a file opened from outside it. */
  readonly path: string | null;
  /** The text shown, unsaved edits included. */
  readonly contents: string | undefined;
}) {
  const navigation = useCodeNavigation(scope);

  // Files opened by host path, such as a dependency, are looked up from the repository that holds them.
  const locate = (path: string) => {
    if (!isHostPath(path)) return { path };
    const inWorkspace = workspaceRelativeFilePath(path, scope.cwd);
    if (inWorkspace && inWorkspace !== ".") return { path: inWorkspace };
    const { repositoryRoot } = scope;
    const inRepository = workspaceRelativeFilePath(path, repositoryRoot);
    return repositoryRoot && inRepository && inRepository !== "."
      ? { path: inRepository, root: repositoryRoot }
      : null;
  };

  return useTokenCodeNavigation(navigation, (token: CodeToken): TokenQuery => {
    const { path, contents } = scope;
    if (path === null || contents === undefined || !mayNameSymbol(token.tokenText)) return null;
    const located = locate(path);
    if (!located) return navigation.handles(path) ? "outside" : null;
    if (!navigation.handles(located.path)) return null;
    return {
      ...located,
      lineNumber: token.lineNumber,
      character: token.lineCharStart,
      content: contents,
    };
  });
}
