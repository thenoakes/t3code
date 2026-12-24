// Fork: the build behind the Nexus wordmark popover. Only Nexus's desktop app offers the bridge.
import type { NexusBuildBridge, NexusBuildStatus } from "@t3tools/contracts/forkNexusBuild";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Atom from "effect/reactivity/Atom";

import { environmentCatalog } from "~/connection/catalog";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { environmentThreadShells, localKeepAliveEnvironmentIds } from "./threads";

class NexusBuildLoadError extends Schema.TaggedError<NexusBuildLoadError>()("NexusBuildLoadError", {
  cause: Schema.Defect(),
}) {
  override get message(): string {
    return "Failed to read this Nexus build.";
  }
}

export function getNexusBuildBridge(): NexusBuildBridge | undefined {
  return typeof window === "undefined" ? undefined : window.desktopBridge?.nexusBuild;
}

const loadNexusBuildStatus = Effect.fn("loadNexusBuildStatus")(function* () {
  const bridge = getNexusBuildBridge();
  return yield* Effect.tryPromise({
    try: (): Promise<NexusBuildStatus> =>
      bridge ? bridge.getStatus() : Promise.reject(new Error("No Nexus build bridge.")),
    catch: (cause) => new NexusBuildLoadError({ cause }),
  });
});

export const nexusBuildStatusAtom = Atom.make(loadNexusBuildStatus()).pipe(
  Atom.keepAlive,
  Atom.swr({ staleTime: 60_000, revalidateOnMount: true }),
  Atom.withLabel("desktop:nexus-build:load"),
);

export function refreshNexusBuildStatus(): void {
  appAtomRegistry.refresh(nexusBuildStatusAtom);
}

const RUNNING_STATUSES = new Set(["preparing", "queued", "starting", "running"]);

/** Threads running on the servers this app hosts, which restarting Nexus interrupts. */
export const localRunningThreadCountAtom = Atom.make((get) => {
  let count = 0;
  for (const environmentId of localKeepAliveEnvironmentIds(
    get(environmentCatalog.catalogValueAtom),
  )) {
    for (const thread of get(environmentThreadShells.environmentThreadsAtom(environmentId))) {
      if (RUNNING_STATUSES.has(thread.status)) count += 1;
    }
  }
  return count;
}).pipe(Atom.withLabel("desktop:nexus-build:local-running-threads"));
