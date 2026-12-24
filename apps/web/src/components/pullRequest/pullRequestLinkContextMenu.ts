import type { ContextMenuItem, ContextMenuSource } from "@t3tools/contracts/ipc";
import {
  type SourceControlDefinition,
  UNKNOWN_SOURCE_CONTROL_CLIENT,
} from "@t3tools/client-runtime/source-control-clients";

import { type M, mSource, getMessages, msg } from "gt-react";

import { writeTextToClipboard } from "~/hooks/useCopyToClipboard";
import type { MessageResolver } from "~/i18n/messages";
import { readLocalApi } from "~/localApi";

import { toastManager } from "../ui/toast";

export type PullRequestLinkContextMenuAction = "copy-link" | "copy-number" | "open-external";

export const openOnHostLabel = (
  host: SourceControlDefinition,
  resolve: MessageResolver = mSource,
): string =>
  host === UNKNOWN_SOURCE_CONTROL_CLIENT
    ? resolve(msg("Open on host"))
    : resolve(msg`Open on ${{ host: host.label }}`);

function pullRequestLinkContextMenuItems(
  openLabel: string,
  m: M,
  hasNumber: boolean,
): readonly ContextMenuItem<PullRequestLinkContextMenuAction>[] {
  return [
    { id: "copy-link", label: m(msg("Copy link")), icon: "copy" },
    ...(hasNumber ? [{ id: "copy-number" as const, label: m(msg("Copy number")) }] : []),
    { id: "open-external", label: openLabel },
  ];
}

export async function showPullRequestLinkContextMenu({
  url,
  number,
  openLabel,
  position,
  source,
}: {
  readonly url: string;
  readonly number?: number;
  readonly openLabel: string;
  readonly position: { readonly x: number; readonly y: number };
  readonly source: ContextMenuSource;
}): Promise<void> {
  const m = await getMessages();
  const api = readLocalApi();
  if (!api) return;
  let action: PullRequestLinkContextMenuAction | null = null;
  try {
    action = await api.contextMenu.show(
      pullRequestLinkContextMenuItems(openLabel, m, number !== undefined),
      position,
      source,
    );
  } catch {
    return;
  }
  try {
    if (action === "copy-link")
      await writeTextToClipboard(url, {
        target: "link",
        unavailableMessage: msg("Clipboard API is unavailable while copying link."),
        failureMessage: msg("Failed to copy link to the clipboard."),
      });
    else if (action === "copy-number")
      await writeTextToClipboard(`#${number}`, {
        target: "number",
        unavailableMessage: msg("Clipboard API is unavailable while copying number."),
        failureMessage: msg("Failed to copy number to the clipboard."),
      });
    else if (action === "open-external") await api.shell.openExternal(url);
  } catch {
    toastManager.add({
      type: "error",
      title:
        action === "copy-link"
          ? m(msg("Could not copy the link"))
          : action === "copy-number"
            ? m(msg("Could not copy the number"))
            : m(msg("Could not open the link")),
    });
  }
}
