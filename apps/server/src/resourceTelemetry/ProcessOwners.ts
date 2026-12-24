// Fork: which thread, terminal or agent server each spawned process belongs to, for the memory
// indicator. Claims are synchronous so spawn callbacks can make them as the process starts.
import type { MemoryOwner } from "@t3tools/contracts/forkMemoryReport";
import * as Context from "effect/Context";

/** The owners a spawn site can claim; the report derives the rest. */
export type ClaimedOwner = Extract<MemoryOwner, { kind: "agent" | "agent-server" | "terminal" }>;

export interface ProcessOwnersShape {
  /** Returns the release to call when the process exits. A missing pid claims nothing. */
  readonly claim: (pid: number | undefined, owner: ClaimedOwner) => () => void;
  readonly snapshot: () => ReadonlyMap<number, ClaimedOwner>;
}

export const makeProcessOwners = (): ProcessOwnersShape => {
  const owners = new Map<number, ClaimedOwner>();
  return {
    claim: (pid, owner) => {
      if (pid === undefined || !Number.isInteger(pid) || pid <= 0) return () => undefined;
      owners.set(pid, owner);
      // A reused pid may have been claimed again since; only clear this claim.
      return () => {
        if (owners.get(pid) === owner) owners.delete(pid);
      };
    },
    snapshot: () => new Map(owners),
  };
};

const shared = makeProcessOwners();

/** One registry per server process, so spawn sites and the report see the same claims. */
export const ProcessOwners = Context.Reference<ProcessOwnersShape>(
  "t3/resourceTelemetry/ProcessOwners",
  { defaultValue: () => shared },
);
