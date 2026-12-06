import * as Option from "effect/Option";
import { describe, expect, it } from "vite-plus/test";

import { LANGUAGE_SERVER_PRESETS } from "./codeNavigationPresets";
import { parseLanguageServerDraft } from "./CodeNavigationSettings";

const typescript = LANGUAGE_SERVER_PRESETS[0]!;

describe("parseLanguageServerDraft", () => {
  it("reads arguments and extensions as words, adding missing dots", () => {
    const parsed = parseLanguageServerDraft(typescript, {
      name: " Ruby ",
      command: "ruby-lsp",
      args: "--stdio  --debug",
      extensions: "rb, .RAKE",
    });
    expect(Option.getOrThrow(parsed)).toMatchObject({
      id: "typescript",
      name: "Ruby",
      args: ["--stdio", "--debug"],
      fileExtensions: [".rb", ".rake"],
    });
  });

  it("needs a name, a command and at least one extension", () => {
    const valid = { name: "Ruby", command: "ruby-lsp", args: "", extensions: ".rb" };
    expect(Option.isSome(parseLanguageServerDraft(typescript, valid))).toBe(true);
    for (const missing of ["name", "command", "extensions"] as const) {
      expect(
        Option.isNone(parseLanguageServerDraft(typescript, { ...valid, [missing]: " " })),
      ).toBe(true);
    }
  });
});
