// Fork: the Sign-in checks optional feature.
import { WS_METHODS } from "@t3tools/contracts/rpc";
import { createEnvironmentRpcQueryAtomFamily } from "@t3tools/client-runtime/state/runtime";

import { connectionAtomRuntime } from "../connection/runtime";

/** Rechecks whenever a reader mounts after the floor, as well as on `useLiveRefresh`. */
export const SIGN_IN_CHECKS_FLOOR_MS = 15 * 60_000;

export const signInChecksStatus = createEnvironmentRpcQueryAtomFamily(connectionAtomRuntime, {
  label: "environment-data:sign-in-checks:status",
  tag: WS_METHODS.signInChecksStatus,
  staleTimeMs: SIGN_IN_CHECKS_FLOOR_MS,
});
