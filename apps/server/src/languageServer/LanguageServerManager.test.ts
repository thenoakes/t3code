import * as NodeServices from "@effect/platform-node/NodeServices";
import type { LanguageServerConfig } from "@t3tools/contracts/languageServer";
import * as HostProcess from "@t3tools/shared/HostProcess";
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Fiber from "effect/Fiber";
import * as Path from "effect/Path";
import * as TestClock from "effect/testing/TestClock";

import * as ServerSettings from "../serverSettings.ts";
import * as LanguageServerManager from "./LanguageServerManager.ts";

// Logs each start to starts.log. Text in an opened file steers it: CRASH exits, SILENT never
// answers, ASK first sends a configuration request, SLOW publishes diagnostics late and finds
// nothing until then, as tsserver does before it has loaded the project. A definition names one
// location twice.
const FAKE_LANGUAGE_SERVER = `#!/usr/bin/env node
const fs = require("fs");
const path = require("path");
fs.appendFileSync("starts.log", JSON.stringify(process.argv.slice(2)) + "\\n");
const docs = new Map();
let waiting = null;
let loaded = false;
const send = (message) => {
  const body = JSON.stringify({ jsonrpc: "2.0", ...message });
  process.stdout.write("Content-Length: " + Buffer.byteLength(body) + "\\r\\n\\r\\n" + body);
};
const range = (line) => ({ start: { line, character: 0 }, end: { line, character: 1 } });
const answerDefinition = (message) => {
  const uri = message.params.textDocument.uri;
  send({
    id: message.id,
    result: [
      { uri, range: range(1) },
      {
        targetUri: new URL("b.ts", uri).href,
        targetRange: range(0),
        targetSelectionRange: range(0),
      },
      { uri: "file:///outside/dependency.ts", range: range(0) },
      { uri, range: range(1) },
    ],
  });
};
const handle = (message) => {
  switch (message.method) {
    case "initialize":
      return send({ id: message.id, result: { capabilities: {} } });
    case "textDocument/didOpen": {
      const { uri, text } = message.params.textDocument;
      docs.set(uri, text);
      const publish = () => {
        loaded = true;
        send({ method: "textDocument/publishDiagnostics", params: { uri, diagnostics: [] } });
      };
      if (text.includes("SLOW")) setTimeout(publish, 50);
      else publish();
      return;
    }
    case "textDocument/didClose":
      return docs.delete(message.params.textDocument.uri);
    case "textDocument/definition": {
      const text = docs.get(message.params.textDocument.uri) ?? "";
      if (text.includes("CRASH")) process.exit(1);
      if (text.includes("SILENT")) return;
      if (!loaded) return send({ id: message.id, result: [] });
      if (text.includes("ASK")) {
        waiting = message;
        return send({ id: "ask", method: "workspace/configuration", params: { items: [{}, {}] } });
      }
      return answerDefinition(message);
    }
    case "textDocument/references":
      return send({ id: message.id, result: [{ uri: message.params.textDocument.uri, range: range(1) }] });
    case "shutdown":
      return send({ id: message.id, result: null });
    case "exit":
      return process.exit(0);
    case undefined:
      if (message.id === "ask" && JSON.stringify(message.result) === "[null,null]") {
        answerDefinition(waiting);
      }
      return;
  }
};
let buffer = Buffer.alloc(0);
process.stdin.on("data", (chunk) => {
  buffer = Buffer.concat([buffer, chunk]);
  for (;;) {
    const end = buffer.indexOf("\\r\\n\\r\\n");
    if (end < 0) return;
    const length = Number(/Content-Length: (\\d+)/i.exec(buffer.subarray(0, end).toString())[1]);
    if (buffer.length < end + 4 + length) return;
    const message = JSON.parse(buffer.subarray(end + 4, end + 4 + length).toString());
    buffer = buffer.subarray(end + 4 + length);
    handle(message);
  }
});
`;

const fakeServer = (overrides: Partial<LanguageServerConfig> = {}): LanguageServerConfig => ({
  id: "fake",
  name: "Fake",
  enabled: true,
  command: "fake-language-server",
  args: [],
  fileExtensions: [".ts"],
  ...overrides,
});

const layer = LanguageServerManager.layer.pipe(
  Layer.provideMerge(ServerSettings.ServerSettingsService.layerTest()),
  Layer.provideMerge(NodeServices.layer),
);

const workspace = Effect.fn("test.workspace")(function* (
  servers: ReadonlyArray<LanguageServerConfig>,
) {
  const fileSystem = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const settings = yield* ServerSettings.ServerSettingsService;
  const cwd = yield* fileSystem.makeTempDirectoryScoped();
  const bin = path.join(cwd, "node_modules", ".bin");
  yield* fileSystem.makeDirectory(bin, { recursive: true });
  const script = path.join(bin, "fake-language-server");
  yield* fileSystem.writeFileString(script, FAKE_LANGUAGE_SERVER);
  yield* fileSystem.chmod(script, 0o755);
  yield* fileSystem.makeDirectory(path.join(cwd, "src"));
  yield* fileSystem.writeFileString(path.join(cwd, "src", "a.ts"), "disk 0\ndisk 1\n");
  yield* fileSystem.writeFileString(path.join(cwd, "src", "b.ts"), "  export const b = 1;\n");
  yield* settings.updateSettings({ languageServers: servers });
  const starts = fileSystem
    .readFileString(path.join(cwd, "starts.log"))
    .pipe(Effect.map((log) => log.trim().split("\n")));
  return { cwd, starts };
});

const at = { line: 0, character: 0 };

describe("LanguageServerManager", () => {
  it.effect("answers a definition from the shown text, with each location's line", () =>
    Effect.gen(function* () {
      const { cwd } = yield* workspace([fakeServer()]);
      const manager = yield* LanguageServerManager.LanguageServerManager;
      const result = yield* manager.definition({
        cwd,
        path: "src/a.ts",
        position: at,
        content: "shown 0\n  shown 1\n",
      });
      expect(result.truncated).toBe(false);
      expect(result.loading).toBe(false);
      expect(
        result.locations.map(({ relativePath, preview }) => ({ relativePath, preview })),
      ).toEqual([
        { relativePath: "src/a.ts", preview: "shown 1" },
        { relativePath: "src/b.ts", preview: "export const b = 1;" },
        { relativePath: undefined, preview: "" },
      ]);
      expect(result.locations[2]?.path).toBe("/outside/dependency.ts");
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("reads the file from disk when no text is shown", () =>
    Effect.gen(function* () {
      const { cwd } = yield* workspace([fakeServer()]);
      const manager = yield* LanguageServerManager.LanguageServerManager;
      const result = yield* manager.references({ cwd, path: "src/a.ts", position: at });
      expect(result.locations[0]?.preview).toBe("disk 1");
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("finds a server installed in a parent folder, as in a monorepo", () =>
    Effect.gen(function* () {
      const { cwd } = yield* workspace([fakeServer()]);
      const fileSystem = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const pkg = path.join(cwd, "packages", "app");
      yield* fileSystem.makeDirectory(path.join(pkg, "src"), { recursive: true });
      yield* fileSystem.writeFileString(path.join(pkg, "src", "a.ts"), "pkg 0\npkg 1\n");
      const manager = yield* LanguageServerManager.LanguageServerManager;
      const result = yield* manager.references({ cwd: pkg, path: "src/a.ts", position: at });
      expect(result.locations[0]?.preview).toBe("pkg 1");
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("keeps one server per workspace until its settings change or it exits", () =>
    Effect.gen(function* () {
      const { cwd, starts } = yield* workspace([fakeServer()]);
      const manager = yield* LanguageServerManager.LanguageServerManager;
      const settings = yield* ServerSettings.ServerSettingsService;
      const query = (content: string) =>
        manager.definition({ cwd, path: "src/a.ts", position: at, content });

      yield* query("one");
      yield* query("two");
      expect(yield* starts).toEqual(["[]"]);

      yield* settings.updateSettings({ languageServers: [fakeServer({ args: ["--next"] })] });
      yield* query("three");
      expect(yield* starts).toEqual(["[]", '["--next"]']);

      const crashed = yield* query("CRASH").pipe(Effect.flip);
      expect(crashed._tag).toBe("LanguageServerRequestError");
      yield* query("after");
      expect(yield* starts).toEqual(["[]", '["--next"]', '["--next"]']);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("gives up on an unanswered request without blocking the next", () =>
    Effect.gen(function* () {
      const { cwd } = yield* workspace([fakeServer()]);
      const manager = yield* LanguageServerManager.LanguageServerManager;
      const query = (content: string) =>
        manager.definition({ cwd, path: "src/a.ts", position: at, content });
      yield* query("start");
      const silent = yield* query("SILENT").pipe(Effect.flip, Effect.forkScoped);
      yield* TestClock.adjust("21 seconds");
      expect((yield* Fiber.join(silent))._tag).toBe("LanguageServerRequestError");
      expect((yield* query("next")).locations).toHaveLength(3);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("stops a server left idle and starts it again when needed", () =>
    Effect.gen(function* () {
      const { cwd, starts } = yield* workspace([fakeServer()]);
      const manager = yield* LanguageServerManager.LanguageServerManager;
      const query = manager.definition({ cwd, path: "src/a.ts", position: at, content: "x" });
      yield* query;
      yield* TestClock.adjust("4 minutes");
      yield* query;
      expect(yield* starts).toEqual(["[]"]);
      yield* TestClock.adjust("7 minutes");
      yield* query;
      expect(yield* starts).toEqual(["[]", "[]"]);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("answers the server's configuration requests", () =>
    Effect.gen(function* () {
      const { cwd } = yield* workspace([fakeServer()]);
      const manager = yield* LanguageServerManager.LanguageServerManager;
      const asked = yield* manager.definition({
        cwd,
        path: "src/a.ts",
        position: at,
        content: "ASK",
      });
      expect(asked.locations).toHaveLength(3);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("waits for a new server to load its project before asking it", () =>
    Effect.gen(function* () {
      const { cwd } = yield* workspace([fakeServer()]);
      const manager = yield* LanguageServerManager.LanguageServerManager;
      const result = yield* manager.definition({
        cwd,
        path: "src/a.ts",
        position: at,
        content: "SLOW",
      });
      expect(result.locations).toHaveLength(3);
      expect(result.loading).toBe(false);
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("names the file when no enabled server handles it", () =>
    Effect.gen(function* () {
      const { cwd } = yield* workspace([
        fakeServer(),
        fakeServer({ id: "md", enabled: false, fileExtensions: [".md"] }),
      ]);
      const manager = yield* LanguageServerManager.LanguageServerManager;
      const error = yield* manager
        .definition({ cwd, path: "README.md", position: at })
        .pipe(Effect.flip);
      expect(error._tag).toBe("LanguageServerNotConfiguredError");
      expect(error.message).toBe("No language server is set up for README.md.");
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("starts no server while code navigation is off", () =>
    Effect.gen(function* () {
      const { cwd } = yield* workspace([fakeServer()]);
      const settings = yield* ServerSettings.ServerSettingsService;
      yield* settings.updateSettings({ codeNavigationEnabled: false });
      const manager = yield* LanguageServerManager.LanguageServerManager;
      const error = yield* manager
        .definition({ cwd, path: "src/a.ts", position: at })
        .pipe(Effect.flip);
      expect(error._tag).toBe("LanguageServerNotConfiguredError");
    }).pipe(Effect.scoped, Effect.provide(layer)),
  );

  it.effect("names the command when it is neither in the workspace nor on PATH", () =>
    Effect.gen(function* () {
      const { cwd } = yield* workspace([fakeServer({ command: "missing-language-server" })]);
      const manager = yield* LanguageServerManager.LanguageServerManager;
      const error = yield* manager
        .definition({ cwd, path: "src/a.ts", position: at })
        .pipe(Effect.flip);
      expect(error._tag).toBe("LanguageServerNotFoundError");
      expect(error.message).toContain("missing-language-server");
    }).pipe(
      Effect.scoped,
      Effect.provideService(HostProcess.Environment, { PATH: "" }),
      Effect.provide(layer),
    ),
  );
});
