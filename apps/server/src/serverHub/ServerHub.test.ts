// Fork: the Server hub feature, against a fake hub built from its API.
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, it } from "@effect/vitest";
import type { ServerHubState } from "@t3tools/contracts/serverHub";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Queue from "effect/Queue";
import * as Stream from "effect/Stream";
import * as FetchHttpClient from "effect/http/FetchHttpClient";

import * as ServerSettings from "../serverSettings.ts";
import * as ServerHub from "./ServerHub.ts";
import { startFakeServerHub, type FakeServerHubOptions } from "./testing/fakeServerHub.ts";

const layerFor = (url: string, enabled = true, command = "") =>
  ServerHub.layer.pipe(
    Layer.provideMerge(
      ServerSettings.ServerSettingsService.layerTest({
        serverHubEnabled: enabled,
        serverHubUrl: url,
        serverHubCommand: command,
      }),
    ),
    Layer.provideMerge(FetchHttpClient.layer),
    Layer.provideMerge(NodeServices.layer),
  );

const withHub = (options: FakeServerHubOptions = {}) =>
  Effect.acquireRelease(
    Effect.promise(() => startFakeServerHub(options)),
    (hub) => Effect.promise(() => hub.close()),
  );

/** Collects the shared state, so a test waits for the one it expects. */
const watch = Effect.gen(function* () {
  const hub = yield* ServerHub.ServerHub;
  const seen = yield* Queue.unbounded<ServerHubState>();
  yield* Effect.forkScoped(Stream.runForEach(hub.states, (state) => Queue.offer(seen, state)));
  return (matches: (state: ServerHubState) => boolean) =>
    Queue.take(seen).pipe(Effect.repeat({ until: matches }), Effect.timeout("10 seconds"));
});

const runningStatuses = (state: ServerHubState) =>
  state.status?.running.map((server) => `${server.definition}:${server.status}`) ?? [];

it.live("lists, starts and stops servers, following the hub's events", () =>
  Effect.gen(function* () {
    const fake = yield* withHub();
    yield* Effect.gen(function* () {
      const hub = yield* ServerHub.ServerHub;
      const next = yield* watch;
      const connected = yield* next((state) => state.reachable);
      expect(connected.features).toEqual(["identity", "events", "prepareWorktree"]);
      expect(connected.status?.definitions.map((definition) => definition.key)).toEqual([
        "app",
        "static",
        "broken",
      ]);

      const started = yield* hub.start({ name: "app", worktree: "/repo" });
      expect(started).toMatchObject({ status: "ready", definition: "app" });
      const ready = yield* next((state) => runningStatuses(state).includes("app:ready"));
      expect(ready.status?.running[0]?.url).toMatch(/^http:\/\/app-1\.localhost/);
      expect(ready.status?.identity).toMatchObject({ label: "Test user", state: "ok" });
      expect(ready.status?.running[0]?.identity).toMatchObject({ label: "Test user", own: false });

      yield* hub.stop({ id: started.id });
      yield* next((state) => state.status?.running.length === 0);
    }).pipe(Effect.provide(layerFor(fake.url)));
  }).pipe(Effect.scoped),
);

it.live("polls when the hub lists no events, and treats a missing /api/info as v1", () =>
  Effect.gen(function* () {
    const fake = yield* withHub({ features: null });
    yield* Effect.gen(function* () {
      const hub = yield* ServerHub.ServerHub;
      const next = yield* watch;
      const connected = yield* next((state) => state.reachable);
      expect(connected.features).toEqual([]);
      yield* hub.start({ name: "static", worktree: "/repo" });
      yield* next((state) => runningStatuses(state).includes("static:ready"));
    }).pipe(Effect.provide(layerFor(fake.url)));
  }).pipe(Effect.scoped),
);

it.live("shows a server that fails with its error, and a second copy as its own row", () =>
  Effect.gen(function* () {
    const fake = yield* withHub();
    yield* Effect.gen(function* () {
      const hub = yield* ServerHub.ServerHub;
      const next = yield* watch;
      yield* hub.start({ name: "broken", worktree: "/repo" });
      const failed = yield* next((state) => runningStatuses(state).includes("broken:failed"));
      expect(failed.status?.running[0]?.error).toBe("exited with code 1");

      yield* hub.start({ name: "static", worktree: "/repo" });
      yield* hub.start({ name: "static", worktree: "/repo", another: true });
      const both = yield* next(
        (state) =>
          state.status?.running.filter((server) => server.definition === "static").length === 2,
      );
      const urls = both.status?.running
        .filter((server) => server.definition === "static")
        .map((server) => server.url);
      expect(new Set(urls).size).toBe(2);
    }).pipe(Effect.provide(layerFor(fake.url)));
  }).pipe(Effect.scoped),
);

it.live("reads a server's logs", () =>
  Effect.gen(function* () {
    const fake = yield* withHub();
    yield* Effect.gen(function* () {
      const hub = yield* ServerHub.ServerHub;
      const started = yield* hub.start({ name: "static", worktree: "/repo" });
      const { logs } = yield* hub.logs({ id: started.id, lines: 50 });
      expect(logs).toContain("[run] ready");
    }).pipe(Effect.provide(layerFor(fake.url)));
  }).pipe(Effect.scoped),
);

it.live("reports an unreachable hub, then recovers once it starts", () =>
  Effect.gen(function* () {
    const first = yield* Effect.promise(() => startFakeServerHub());
    const url = first.url;
    const port = Number(new URL(url).port);
    yield* Effect.promise(() => first.close());

    yield* Effect.gen(function* () {
      const hub = yield* ServerHub.ServerHub;
      const next = yield* watch;
      const down = yield* next((state) => state.enabled);
      expect(down).toMatchObject({ reachable: false, url, status: null });
      expect(down.error).not.toBeNull();

      const revived = yield* withHub({ port });
      yield* hub.refresh;
      const up = yield* next((state) => state.reachable);
      expect(up.url).toBe(revived.url);
    }).pipe(Effect.provide(layerFor(url)));
  }).pipe(Effect.scoped),
);

it.live("does nothing while the feature is off", () =>
  Effect.gen(function* () {
    const fake = yield* withHub();
    yield* Effect.gen(function* () {
      const hub = yield* ServerHub.ServerHub;
      const next = yield* watch;
      expect(yield* next(() => true)).toMatchObject({ enabled: false, reachable: false });
      const error = yield* hub.start({ name: "app", worktree: "/repo" }).pipe(Effect.flip);
      expect(error.detail).toBe("the Server hub is off.");
    }).pipe(Effect.provide(layerFor(fake.url, false)));
  }).pipe(Effect.scoped),
);

it.live("readies a new worktree only when the hub offers it", () =>
  Effect.gen(function* () {
    const fake = yield* withHub();
    yield* Effect.gen(function* () {
      const hub = yield* ServerHub.ServerHub;
      yield* hub.prepareWorktree("/repo-wt");
      expect(fake.prepared).toEqual(["/repo-wt"]);

      fake.setFeatures(["events"]);
      yield* hub.prepareWorktree("/other-wt");
      expect(fake.prepared).toEqual(["/repo-wt"]);
    }).pipe(Effect.provide(layerFor(fake.url)));
  }).pipe(Effect.scoped),
);

it.live("leaves a worktree alone while the feature is off or the hub is down", () =>
  Effect.gen(function* () {
    const fake = yield* withHub();
    yield* Effect.gen(function* () {
      const hub = yield* ServerHub.ServerHub;
      yield* hub.prepareWorktree("/repo-wt");
    }).pipe(Effect.provide(layerFor(fake.url, false)));
    expect(fake.prepared).toEqual([]);

    yield* Effect.gen(function* () {
      const hub = yield* ServerHub.ServerHub;
      yield* hub.prepareWorktree("/repo-wt");
    }).pipe(Effect.provide(layerFor("http://127.0.0.1:1")));
    expect(fake.prepared).toEqual([]);
  }).pipe(Effect.scoped),
);

it.live("runs the hub command while no hub answers, and says why it stopped", () =>
  Effect.gen(function* () {
    const next = yield* watch;
    const down = yield* next((state) => state.error?.includes("code 3") === true);
    expect(down.error).toBe("the hub command exited with code 3: port in use");
  }).pipe(
    Effect.provide(layerFor("http://127.0.0.1:1", true, "echo 'port in use' >&2; exit 3")),
    Effect.scoped,
  ),
);
