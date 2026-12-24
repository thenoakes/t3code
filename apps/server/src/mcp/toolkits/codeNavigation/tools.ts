// Fork: Nexus code navigation for agents.
import { OrchestratorMcpFailure } from "@t3tools/contracts/orchestratorMcp";
import { PositiveInt } from "@t3tools/contracts/baseSchemas";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as McpSchema from "effect/ai/McpSchema";
import * as Tool from "effect/ai/Tool";
import * as Toolkit from "effect/ai/Toolkit";
import * as LanguageServerManager from "../../../languageServer/LanguageServerManager.ts";
import * as ThreadManagementService from "../../../orchestration-v2/ThreadManagementService.ts";
import * as ProjectService from "../../../project/ProjectService.ts";
import * as McpInvocationContext from "../../McpInvocationContext.ts";

const CodeLookupTool = Tool.make("t3_code_lookup", {
  failure: OrchestratorMcpFailure,
  failureMode: "return",
  dependencies: [
    McpInvocationContext.McpInvocationContext,
    ThreadManagementService.ThreadManagementService,
    ProjectService.ProjectService,
    LanguageServerManager.LanguageServerManager,
    FileSystem.FileSystem,
    Path.Path,
  ],
  description:
    "Ask the language server where a symbol in your workspace is defined, or everywhere it is used. Exact where text search is not: it follows imports, re-exports and same-named symbols. Only for languages the user set up in Settings.",
  parameters: Schema.Struct({
    kind: Schema.Literals(["definition", "references"]),
    path: Schema.String.annotate({ description: "The file, relative to your workspace." }),
    line: PositiveInt.annotate({ description: "1-based line where the symbol appears." }),
    symbol: Schema.String.annotate({ description: "The name as written on that line." }),
  }),
  success: Schema.Struct({
    locations: Schema.Array(
      Schema.Struct({
        path: Schema.String,
        line: PositiveInt,
        column: PositiveInt,
        preview: Schema.String,
      }),
    ),
    truncated: Schema.optionalKey(Schema.Boolean),
    note: Schema.optionalKey(Schema.String),
  }),
})
  .annotate(Tool.Readonly, true)
  .annotate(Tool.Destructive, false)
  .annotate(
    McpSchema.EnabledWhen,
    McpInvocationContext.hiddenFromOutsideClientsAndWhileCodeNavigationOff,
  );

export const CodeNavigationToolkit = Toolkit.make(CodeLookupTool);
