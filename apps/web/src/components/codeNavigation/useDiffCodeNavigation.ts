// Fork: Nexus code navigation in diffs. Symbols on removed lines are skipped: the workspace no
// longer has them.
import type { FileDiffContentsLoader, FileDiffMetadata } from "@pierre/diffs";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { useRef } from "react";

import { resolveDiffPathForWorkspace } from "../../diffFileActions";
import { resolveFileDiffPath } from "../../lib/diffRendering";
import { mayNameSymbol } from "./codeNavigation.logic";
import { type CodeNavigationQuery, useCodeNavigation } from "./useCodeNavigation";
import { type CodeToken, type TokenQuery, useTokenCodeNavigation } from "./useTokenCodeNavigation";

interface DiffTokenContext {
  readonly item: { readonly type: string; readonly fileDiff?: FileDiffMetadata };
}

export function useDiffCodeNavigation(scope: {
  readonly environmentId: EnvironmentId | null;
  readonly threadRef: ScopedThreadRef | null;
  readonly cwd: string | undefined;
  readonly repositoryRoot: string | undefined;
  /** Fetches the full files behind a partial patch, such as a pull request's. */
  readonly loadDiffFiles?: FileDiffContentsLoader | undefined;
}) {
  const navigation = useCodeNavigation(scope);
  const loadedContents = useRef(new WeakMap<FileDiffMetadata, Promise<string | null>>());

  // A partial patch, such as an older commit's or a pull request's, may not match the workspace.
  const contentOf = (fileDiff: FileDiffMetadata): CodeNavigationQuery["content"] => {
    if (!fileDiff.isPartial) return fileDiff.additionLines.join("");
    const { loadDiffFiles } = scope;
    if (!loadDiffFiles) return undefined;
    return () => {
      let loaded = loadedContents.current.get(fileDiff);
      if (!loaded) {
        loaded = loadDiffFiles(fileDiff).then(
          (files) => files.newFile.contents,
          () => null,
        );
        loadedContents.current.set(fileDiff, loaded);
      }
      return loaded;
    };
  };

  // A project inside a monorepo still diffs the whole repository; look those files up from its root.
  const locate = (filePath: string) => {
    const path = resolveDiffPathForWorkspace({
      filePath,
      workspaceRoot: scope.cwd,
      repositoryRoot: scope.repositoryRoot,
    });
    if (path) return { path };
    const { repositoryRoot } = scope;
    if (!repositoryRoot || repositoryRoot === scope.cwd) return null;
    const fromRoot = resolveDiffPathForWorkspace({
      filePath,
      workspaceRoot: repositoryRoot,
      repositoryRoot,
    });
    return fromRoot ? { path: fromRoot, root: repositoryRoot } : null;
  };

  return useTokenCodeNavigation(
    navigation,
    (token: CodeToken, context: DiffTokenContext | undefined): TokenQuery => {
      const fileDiff = context?.item.fileDiff;
      if (!fileDiff || token.side === "deletions" || fileDiff.type === "deleted") return null;
      if (!mayNameSymbol(token.tokenText)) return null;
      const filePath = resolveFileDiffPath(fileDiff);
      const located = locate(filePath);
      if (!located) return navigation.handles(filePath) ? "outside" : null;
      if (!navigation.handles(located.path)) return null;
      const content = contentOf(fileDiff);
      return {
        ...located,
        lineNumber: token.lineNumber,
        character: token.lineCharStart,
        ...(content === undefined ? {} : { content }),
      };
    },
  );
}
