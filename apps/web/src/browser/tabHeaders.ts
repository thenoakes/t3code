// Fork: the Tab headers optional feature, as the web reads it from the thread's environment.
import { useAtomValue } from "@effect/atom-react";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { PreviewTabHeaders, TabHeaderDefinition } from "@t3tools/contracts/tabHeaders";

import { serverEnvironment } from "~/state/server";

const NONE: ReadonlyArray<TabHeaderDefinition> = [];

/** The environment's tab headers, or none while the feature is off. */
export function useTabHeaderDefinitions(
  environmentId: EnvironmentId | null,
): ReadonlyArray<TabHeaderDefinition> {
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  return config?.settings.tabHeadersEnabled ? config.settings.tabHeaders : NONE;
}

/** The defined headers a tab has a value for, in definition order. */
export function setTabHeaders(
  definitions: ReadonlyArray<TabHeaderDefinition>,
  values: PreviewTabHeaders | undefined,
): ReadonlyArray<{ readonly definition: TabHeaderDefinition; readonly value: string }> {
  return definitions.flatMap((definition) => {
    const value = values?.[definition.id];
    return value === undefined ? [] : [{ definition, value }];
  });
}
