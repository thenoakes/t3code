import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import type { LanguageServerError } from "@t3tools/contracts/languageServer";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as LanguageServerManager from "../../../languageServer/LanguageServerManager.ts";
import { threadWorkspaceRoot } from "../../../project/threadWorkspaceRoot.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { unavailable } from "../../threadAccess.ts";
import { CodeNavigationToolkit } from "./tools.ts";

const invalid = (message: string) =>
  new OrchestratorMcpFailure({ code: "invalid_request", message });

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The 0-based column of the symbol's first whole-word occurrence on the line. */
export function symbolColumn(lineText: string, symbol: string): number | undefined {
  const match = new RegExp(
    `(?<![\\p{L}\\p{N}_$])${escapeRegExp(symbol)}(?![\\p{L}\\p{N}_$])`,
    "u",
  ).exec(lineText);
  return match?.index;
}

const lookupFailure = (error: LanguageServerError) =>
  error._tag === "LanguageServerNotConfiguredError"
    ? invalid(
        `${error.message} The user can add one in Settings → Nexus tools → Code navigation; until then, search the text.`,
      )
    : new OrchestratorMcpFailure({ code: "orchestration_error", message: error.message });

export const layer = McpToolAccess.toLayer(CodeNavigationToolkit, {
  t3_code_lookup: McpToolAccess.readsAsCaller(({ kind, path: requested, line, symbol }) =>
    Effect.gen(function* () {
      const scope = yield* McpInvocationContext.McpInvocationContext;
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const languageServers = yield* LanguageServerManager.LanguageServerManager;
      const root =
        scope.thread === undefined ? undefined : yield* threadWorkspaceRoot(scope.thread.threadId);
      if (root === undefined) return yield* unavailable();

      const relativePath = path.relative(root, path.resolve(root, requested));
      if (relativePath === "" || relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
        return yield* invalid(`${requested} is not a file in your workspace, ${root}.`);
      }
      const text = yield* fileSystem
        .readFileString(path.join(root, relativePath))
        .pipe(Effect.mapError(() => invalid(`Could not read ${requested} in your workspace.`)));
      const lineText = text.split("\n")[line - 1];
      if (lineText === undefined) {
        return yield* invalid(`${requested} has fewer than ${line} lines.`);
      }
      const character = symbolColumn(lineText, symbol);
      if (character === undefined) {
        return yield* invalid(
          `\`${symbol}\` is not on line ${line} of ${requested}, which reads: ${lineText.trim().slice(0, 200)}`,
        );
      }

      const input = { cwd: root, path: relativePath, position: { line: line - 1, character } };
      const found = yield* (
        kind === "definition"
          ? languageServers.definition(input)
          : languageServers.references(input)
      ).pipe(Effect.mapError(lookupFailure));
      return {
        locations: found.locations.map((location) => ({
          path: location.relativePath ?? location.path,
          line: location.range.start.line + 1,
          column: location.range.start.character + 1,
          preview: location.preview,
        })),
        ...(found.truncated ? { truncated: true } : {}),
        ...(found.loading
          ? { note: "The language server is still loading the project; results may be incomplete." }
          : {}),
      };
    }),
  ),
});
