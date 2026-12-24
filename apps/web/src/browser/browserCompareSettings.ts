// Fork: the Breakpoints optional feature, as the web reads it from the thread's environment.
import { useAtomValue } from "@effect/atom-react";
import type { BrowserBreakpoint } from "@t3tools/contracts/browserBreakpoints";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";

import { serverEnvironment } from "~/state/server";

const NONE: ReadonlyArray<BrowserBreakpoint> = [];

/** The environment's breakpoints, narrowest first, or none while the feature is off. */
export function useBrowserBreakpoints(
  environmentId: EnvironmentId | null,
): ReadonlyArray<BrowserBreakpoint> {
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  return config?.settings.browserBreakpointsEnabled ? config.settings.browserBreakpoints : NONE;
}
