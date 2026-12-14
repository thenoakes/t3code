// oxlint-disable effecttsgo/node-builtin-import, effecttsgo/global-date, effecttsgo/global-timers, effecttsgo/global-console -- a plain Node stand-in for another process, run alone or from tests.
// Fork: a stand-in for a server hub, built from its API v1 contract, for tests and UI work.
// Run it alone with `node apps/server/src/serverHub/testing/fakeServerHub.ts [port]`.
import * as NodeHttp from "node:http";
import type * as NodeNet from "node:net";

interface FakeServer {
  id: string;
  definition: string;
  worktree: string;
  url: string;
  status: "installing" | "starting" | "ready" | "failed" | "stopped";
  error: string | null;
  copy: number | null;
  env: Record<string, string>;
  logs: string[];
}

const DEFINITIONS = [
  {
    key: "app",
    name: "Web app",
    urlName: "app",
    env: { API_URL: "http://localhost:3000" },
    envNotes: { API_URL: "Where the API runs." },
    identity: true,
  },
  {
    key: "static",
    name: "Static files",
    urlName: "static",
    env: {},
    envNotes: {},
    identity: false,
  },
  { key: "broken", name: "Broken app", urlName: "broken", env: {}, envNotes: {}, identity: false },
];

export interface FakeServerHubOptions {
  readonly port?: number;
  /** What `/api/info` lists. Null serves no `/api/info`, as a hub that predates it. */
  readonly features?: ReadonlyArray<string> | null;
  /** How long each of installing and starting lasts. */
  readonly stepMs?: number;
}

export async function startFakeServerHub(options: FakeServerHubOptions = {}) {
  const stepMs = options.stepMs ?? 150;
  let features =
    options.features === undefined ? ["identity", "events", "prepareWorktree"] : options.features;
  const servers = new Map<string, FakeServer>();
  const listeners = new Set<NodeHttp.ServerResponse>();
  const prepared: string[] = [];
  const timers = new Set<NodeJS.Timeout>();
  let origin = "";
  let defaultUser = "Test user";
  const users = new Map<string, string>();
  const identityOf = (id: string | null) => ({
    label: (id === null ? undefined : users.get(id)) ?? defaultUser,
    detail: "Fake org",
    state: "ok",
    own: id !== null && users.has(id),
    chooseUrl: `${origin}/identity${id === null ? "" : `?server=${encodeURIComponent(id)}`}`,
  });

  const status = () => ({
    hubPid: process.pid,
    defaultRepo: null,
    idleStopMinutes: null,
    definitions: DEFINITIONS,
    definitionErrors: [],
    running: [...servers.values()].map(({ logs: _logs, ...server }) => ({
      ...server,
      pids: [],
      startedAt: new Date(0).toISOString(),
      lastUsedAt: new Date().toISOString(),
      openConnections: 0,
      identity:
        features?.includes("identity") && server.definition === "app"
          ? identityOf(server.id)
          : null,
    })),
    identity: features?.includes("identity") ? identityOf(null) : null,
  });
  const publish = () => {
    const frame = `event: status\ndata: ${JSON.stringify(status())}\n\n`;
    for (const response of listeners) response.write(frame);
  };
  const later = (ms: number) =>
    new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        timers.delete(timer);
        resolve();
      }, ms);
      timers.add(timer);
    });

  const startServer = async (body: Record<string, unknown>) => {
    const definition = DEFINITIONS.find(
      (entry) => entry.key === body.name || entry.urlName === body.name,
    );
    if (!definition)
      return { code: 404, body: { error: `No definition named ${String(body.name)}.` } };
    const worktree = String(body.worktree ?? "");
    const same = [...servers.values()].filter(
      (server) => server.definition === definition.key && server.worktree === worktree,
    );
    const existing = typeof body.id === "string" ? servers.get(body.id) : undefined;
    if (!existing && !body.another && same[0])
      return { code: 200, body: { ...same[0], recentLogs: [] } };
    const copy = existing ? existing.copy : body.another ? same.length + 1 : null;
    const id = existing?.id ?? `${definition.urlName}-${servers.size + 1}${copy ? `-${copy}` : ""}`;
    const server: FakeServer = {
      id,
      definition: definition.key,
      worktree,
      url: `http://${id}.localhost:7244`,
      status: "installing",
      error: null,
      copy: copy && copy > 1 ? copy : null,
      env: (body.env as Record<string, string> | undefined) ?? {},
      logs: [`[install] installing ${definition.name}`],
    };
    servers.set(id, server);
    publish();
    await later(stepMs);
    if (servers.get(id) !== server) return { code: 200, body: { ...server, recentLogs: [] } };
    server.status = "starting";
    server.logs.push(`[run] starting ${definition.name}`);
    publish();
    await later(stepMs);
    if (servers.get(id) !== server) return { code: 200, body: { ...server, recentLogs: [] } };
    if (definition.key === "broken") {
      server.status = "failed";
      server.error = "exited with code 1";
      server.logs.push("[run] Error: cannot find module 'missing'");
    } else {
      server.status = "ready";
      server.logs.push("[run] ready");
    }
    publish();
    return { code: 200, body: { ...server, recentLogs: server.logs.slice(-20) } };
  };

  const server = NodeHttp.createServer((request, response) => {
    const url = new URL(request.url ?? "/", origin || "http://localhost");
    const send = (code: number, body: unknown) => {
      response.writeHead(code, { "content-type": "application/json" });
      response.end(JSON.stringify(body));
    };
    const readBody = () =>
      new Promise<Record<string, unknown>>((resolve) => {
        let text = "";
        request.on("data", (chunk) => (text += chunk));
        request.on("end", () => resolve(text ? (JSON.parse(text) as Record<string, unknown>) : {}));
      });

    if (url.pathname === "/api/info") {
      if (features === null) return send(404, { error: "Not found" });
      return send(200, {
        api: 1,
        name: "fake-server-hub",
        version: "test",
        hubPid: process.pid,
        features,
      });
    }
    if (url.pathname === "/api/status") return send(200, status());
    if (url.pathname === "/api/events" && features?.includes("events")) {
      response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache" });
      response.write(`event: status\ndata: ${JSON.stringify(status())}\n\n`);
      listeners.add(response);
      request.on("close", () => listeners.delete(response));
      return;
    }
    if (url.pathname === "/api/definitions") return send(200, DEFINITIONS);
    if (url.pathname === "/identity") {
      const server = url.searchParams.get("server");
      response.writeHead(200, { "content-type": "text/html" });
      return response.end(`<!doctype html><body style="font:14px sans-serif;padding:16px">
<p>Sign in as</p>
${["Jo Bloggs", "Sam Student"]
  .map(
    (name) =>
      `<button style="display:block;margin:8px 0" onclick="pick('${name}')">${name}</button>`,
  )
  .join("")}
<script>
async function pick(name) {
  await fetch("/api/identity-set?server=${server ?? ""}&label=" + encodeURIComponent(name), { method: "POST" });
  parent.postMessage({ type: "server-hub:identity", server: ${JSON.stringify(server)}, done: true }, "*");
}
</script></body>`);
    }
    if (url.pathname === "/api/identity-set" && request.method === "POST") {
      const server = url.searchParams.get("server");
      const label = url.searchParams.get("label") ?? "";
      if (server) users.set(server, label);
      else defaultUser = label;
      publish();
      return send(200, {});
    }
    if (url.pathname === "/api/servers" && request.method === "POST") {
      void readBody()
        .then(startServer)
        .then((result) => send(result.code, result.body));
      return;
    }
    const match = /^\/api\/servers\/([^/]+)\/(stop|logs)$/.exec(url.pathname);
    if (match) {
      const found = servers.get(decodeURIComponent(match[1]!));
      if (!found) return send(404, { error: "No such server." });
      if (match[2] === "logs") return send(200, { ...found, logs: found.logs });
      servers.delete(found.id);
      publish();
      return send(200, { ...found, status: "stopped" });
    }
    if (url.pathname === "/api/worktrees/prepare" && request.method === "POST") {
      void readBody().then((body) => {
        prepared.push(String(body.worktree));
        send(200, {
          worktree: body.worktree,
          repo: null,
          skipped: "nothing to do",
          envFiles: [],
          seeded: false,
          log: [],
        });
      });
      return;
    }
    send(404, { error: "Not found" });
  });

  await new Promise<void>((resolve) => server.listen(options.port ?? 0, "127.0.0.1", resolve));
  origin = `http://127.0.0.1:${(server.address() as NodeNet.AddressInfo).port}`;

  return {
    url: origin,
    prepared,
    setFeatures: (next: ReadonlyArray<string> | null) => {
      features = next;
    },
    close: async () => {
      for (const timer of timers) clearTimeout(timer);
      for (const response of listeners) response.end();
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

if (import.meta.main) {
  const hub = await startFakeServerHub({ port: Number(process.argv[2] ?? 7244), stepMs: 1500 });
  console.log(`fake server hub on ${hub.url}`);
}
