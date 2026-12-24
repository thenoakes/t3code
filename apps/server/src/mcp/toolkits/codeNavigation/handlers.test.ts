import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import { EnvironmentId, ThreadId } from "@t3tools/contracts/baseSchemas";
import {
  type LanguageServerQueryInput,
  LanguageServerNotConfiguredError,
} from "@t3tools/contracts/languageServer";
import { ProviderInstanceId } from "@t3tools/contracts/providerInstance";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";

import { LanguageServerManager } from "../../../languageServer/LanguageServerManager.ts";
import * as ThreadManagement from "../../../orchestration-v2/ThreadManagementService.ts";
import { ProjectService } from "../../../project/ProjectService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";
import * as McpToolAccess from "../../McpToolAccess.ts";
import { liveThreadShell } from "../../McpToolAccess.testkit.ts";
import * as CodeNavigationHandlers from "./handlers.ts";
import { symbolColumn } from "./handlers.ts";
import { CodeNavigationToolkit } from "./tools.ts";

const threadId = ThreadId.make("thread:code-navigation");

it("finds a symbol as a whole word, not inside a longer name", () => {
  expect(symbolColumn("const userId = getUserId(user);", "user")).toBe(25);
  expect(symbolColumn("  $store.items", "$store")).toBe(2);
  expect(symbolColumn("const total = 1;", "user")).toBeUndefined();
});

it.effect("looks a symbol up at its column in the caller's workspace", () =>
  Effect.gen(function* () {
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const workspace = yield* fileSystem.makeTempDirectoryScoped();
    yield* fileSystem.makeDirectory(path.join(workspace, "src"));
    yield* fileSystem.writeFileString(
      path.join(workspace, "src", "app.ts"),
      'import { helper } from "./helper";\nexport const value = helper(1);\n',
    );
    const queries: Array<LanguageServerQueryInput> = [];

    const layerDependencies = Layer.mergeAll(
      Layer.succeed(McpInvocationContext.McpInvocationContext, {
        environmentId: EnvironmentId.make("environment:code-navigation"),
        requestNamespace: "provider:code-navigation",
        thread: {
          threadId,
          providerSessionId: "provider:code-navigation",
          providerInstanceId: ProviderInstanceId.make("codex"),
        },
        client: undefined,
        capabilities: new Set(["orchestration" as const]),
        issuedAt: 0,
      }),
      Layer.succeed(
        ThreadManagement.ThreadManagementService,
        ThreadManagement.ThreadManagementService.of({
          getThreadShell: () =>
            Effect.succeed({ ...liveThreadShell(threadId), worktreePath: workspace }),
        } as unknown as ThreadManagement.ThreadManagementService["Service"]),
      ),
      Layer.succeed(ProjectService, ProjectService.of({} as unknown as ProjectService["Service"])),
      Layer.succeed(
        LanguageServerManager,
        LanguageServerManager.of({
          definition: (input) => {
            queries.push(input);
            return Effect.succeed({
              locations: [
                {
                  path: path.join(workspace, "src", "helper.ts"),
                  relativePath: "src/helper.ts",
                  range: {
                    start: { line: 2, character: 16 },
                    end: { line: 2, character: 22 },
                  },
                  preview: "export function helper(n: number) {",
                },
              ],
              truncated: false,
              loading: false,
            });
          },
          references: (input) =>
            Effect.fail(new LanguageServerNotConfiguredError({ path: input.path })),
        }),
      ),
    );

    yield* Effect.gen(function* () {
      const toolkit = yield* CodeNavigationToolkit;
      const call = (params: Parameters<typeof toolkit.handle<"t3_code_lookup">>[1]) =>
        toolkit.handle("t3_code_lookup", params).pipe(
          Stream.unwrap,
          Stream.runCollect,
          Effect.map((parts) => parts.at(-1)?.result),
        );

      expect(
        yield* call({ kind: "definition", path: "src/app.ts", line: 2, symbol: "helper" }),
      ).toEqual({
        locations: [
          {
            path: "src/helper.ts",
            line: 3,
            column: 17,
            preview: "export function helper(n: number) {",
          },
        ],
      });
      expect(queries).toEqual([
        { cwd: workspace, path: "src/app.ts", position: { line: 1, character: 21 } },
      ]);

      expect(
        yield* call({ kind: "definition", path: "src/app.ts", line: 2, symbol: "missing" }),
      ).toMatchObject({ code: "invalid_request" });
      expect(
        yield* call({ kind: "definition", path: "../outside.ts", line: 1, symbol: "x" }),
      ).toMatchObject({ code: "invalid_request" });
      expect(
        yield* call({ kind: "references", path: "src/app.ts", line: 2, symbol: "helper" }),
      ).toMatchObject({
        code: "invalid_request",
        message: expect.stringContaining("Settings → Nexus tools → Code navigation"),
      });
      expect(queries).toHaveLength(1);
    }).pipe(
      Effect.provide(
        McpToolAccess.HandlersLayer.layer(CodeNavigationHandlers.layer).pipe(
          Layer.provideMerge(layerDependencies),
        ),
      ),
    );
  }).pipe(Effect.scoped, Effect.provide(NodeServices.layer)),
);
