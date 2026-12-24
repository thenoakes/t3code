// Fork: Nexus code navigation.
import type { ContextMenuItem } from "@t3tools/contracts/ipc";
import type { LanguageServerLocation } from "@t3tools/contracts/languageServer";

import { isMacPlatform } from "../../lib/utils";

/** Cmd-click on macOS, Ctrl-click elsewhere, as in editors. */
export function isCodeNavigationClick(
  event: Pick<MouseEvent, "metaKey" | "ctrlKey" | "altKey" | "shiftKey">,
  platform = typeof navigator === "undefined" ? "" : navigator.platform,
): boolean {
  if (event.altKey || event.shiftKey) return false;
  return isMacPlatform(platform)
    ? event.metaKey && !event.ctrlKey
    : event.ctrlKey && !event.metaKey;
}

/** One row per location: its code, then file and line in the short detail column. */
export function codeLocationMenuItems(
  locations: ReadonlyArray<LanguageServerLocation>,
): ContextMenuItem[] {
  return locations.map((location, index) => {
    const path = location.relativePath ?? location.path;
    const file = path.slice(Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
    return {
      id: String(index),
      label: location.preview || path,
      detail: `${file}:${location.range.start.line + 1}`,
    };
  });
}

const IDENTIFIER = /^[\p{L}_$][\p{L}\p{N}_$]*$/u;

/** Strings, numbers and punctuation never name a symbol, so they skip the server. */
export function mayNameSymbol(tokenText: string): boolean {
  return IDENTIFIER.test(tokenText.trim());
}
