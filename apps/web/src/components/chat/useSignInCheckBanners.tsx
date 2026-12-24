// Fork: the Sign-in checks optional feature's composer banners.
import { useAtomValue } from "@effect/atom-react";
import { AuthTerminalOperateScope } from "@t3tools/contracts/auth";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { T, useGT } from "gt-react";
import { KeyRoundIcon } from "lucide-react";
import { useState } from "react";

import { useLiveRefresh } from "../../hooks/useLiveRefresh";
import { serverEnvironment } from "../../state/server";
import { readEnvironmentScope } from "../../state/session";
import { SIGN_IN_CHECKS_FLOOR_MS, signInChecksStatus } from "../../state/signInChecks";
import { useEnvironmentQuery } from "../../state/query";
import { Button } from "../ui/button";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";

const NONE: ComposerBannerStackItem[] = [];
const HOURLY_MS = 60 * 60_000;

/** A banner for each check that says the user is signed out on the thread's server. */
export function useSignInCheckBanners(input: {
  readonly environmentId: EnvironmentId;
  readonly runInTerminal: ((command: string) => void) | null;
}): ComposerBannerStackItem[] {
  const { environmentId, runInTerminal } = input;
  const gt = useGT();
  const config = useAtomValue(serverEnvironment.configValueAtom(environmentId));
  const enabled =
    config?.settings.signInChecksEnabled === true && config.settings.signInChecks.length > 0;
  const status = useEnvironmentQuery(
    enabled ? signInChecksStatus({ environmentId, input: {} }) : null,
  );
  // Results a dismissal hides; the next check brings its banner back if still signed out.
  const [dismissedUpdatedAt, setDismissedUpdatedAt] = useState<Record<string, number>>({});
  // After a sign-in starts, coming back to the window rechecks without waiting out the floor.
  const [signingIn, setSigningIn] = useState(false);
  const signedOut = status.data?.checks.filter((check) => !check.signedIn) ?? [];

  useLiveRefresh(
    () => {
      const age = Date.now() - status.dataUpdatedAt;
      if (
        status.isPending ||
        (!(signingIn && signedOut.length > 0) && age < SIGN_IN_CHECKS_FLOOR_MS)
      )
        return false;
      status.refresh();
    },
    { enabled, key: `sign-in-checks:${environmentId}`, intervalMs: HOURLY_MS },
  );

  if (!enabled || signedOut.length === 0) return NONE;
  const canSignIn =
    runInTerminal !== null && readEnvironmentScope(environmentId, AuthTerminalOperateScope);
  return signedOut
    .filter((check) => dismissedUpdatedAt[check.id] !== status.dataUpdatedAt)
    .map((check): ComposerBannerStackItem => ({
      id: `sign-in-check:${environmentId}:${check.id}`,
      variant: "warning",
      group: "environment",
      icon: <KeyRoundIcon />,
      title: gt`Signed out of ${{ name: check.name }}`,
      description: check.detail ?? gt`Agents that need it will fail until you sign in.`,
      actions: (
        <>
          {canSignIn ? (
            <Button
              size="xs"
              variant="ghost"
              title={gt`Runs ${{ command: check.signInCommand }} in the terminal`}
              onClick={() => {
                setSigningIn(true);
                runInTerminal(check.signInCommand);
              }}
            >
              <T>Sign in</T>
            </Button>
          ) : null}
          <Button
            size="xs"
            variant="ghost"
            disabled={status.isPending}
            onClick={() => status.refresh()}
          >
            <T>Check again</T>
          </Button>
        </>
      ),
      dismissLabel: gt`Dismiss until the next check`,
      onDismiss: () =>
        setDismissedUpdatedAt((current) => ({ ...current, [check.id]: status.dataUpdatedAt })),
    }));
}
