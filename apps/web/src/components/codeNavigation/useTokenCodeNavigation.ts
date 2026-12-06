// Fork: Nexus code navigation. Cmd-click, Cmd-hover and right-click on the tokens of a Pierre code
// view; each view maps a token to a lookup.
import type { DiffTokenEventBaseProps, TokenEventBase } from "@pierre/diffs";
import { type RefObject, useEffect, useRef } from "react";

import { isCodeNavigationClick } from "./codeNavigation.logic";
import type {
  CodeNavigationLookup,
  CodeNavigationQuery,
  useCodeNavigation,
} from "./useCodeNavigation";

/** Code views pass a file's token without a side. */
export type CodeToken = TokenEventBase & { readonly side?: DiffTokenEventBaseProps["side"] };

/** "outside" when the token's file can't be looked up from the workspace or its repository. */
export type TokenQuery = CodeNavigationQuery | "outside" | null;

interface HoveredToken {
  readonly token: CodeToken;
  readonly query: TokenQuery;
  readonly lookup: (query: CodeNavigationQuery) => Promise<CodeNavigationLookup | null>;
  held: boolean;
  definition?: Promise<CodeNavigationLookup | null>;
}

type ModifierKeys = Parameters<typeof isCodeNavigationClick>[0];

const hasDefinition = (outcome: CodeNavigationLookup | null | undefined) =>
  outcome?._tag === "Found" && outcome.value.locations.length > 0;

/**
 * While Cmd (Ctrl) is held, asks for the hovered symbol's definition and styles it as a link once
 * one is found, as editors do. The answer is kept for the click.
 */
function syncLink(hovered: RefObject<HoveredToken | null>, keys: ModifierKeys | null) {
  const current = hovered.current;
  if (!current) return;
  current.held = keys !== null && isCodeNavigationClick(keys);
  const { query } = current;
  if (!current.held || query === null || query === "outside") {
    styleLink(current.token, false);
    return;
  }
  current.definition ??= current.lookup(query);
  void current.definition.then((outcome) => {
    // A server still loading the project may know the symbol on the next press.
    if (outcome?._tag === "Found" && outcome.value.loading) delete current.definition;
    if (hovered.current === current && current.held) {
      styleLink(current.token, hasDefinition(outcome));
    }
  });
}

function styleLink(token: CodeToken, on: boolean) {
  token.tokenElement.style.cursor = on ? "pointer" : "";
  token.tokenElement.style.textDecoration = on ? "underline" : "";
}

/** Single files pass no context; code view items do. */
export function useTokenCodeNavigation<Context>(
  navigation: ReturnType<typeof useCodeNavigation>,
  queryFor: (token: CodeToken, context: Context | undefined) => TokenQuery,
) {
  const hovered = useRef<HoveredToken | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- pressing or releasing Cmd over a symbol must restyle it without a pointer move
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => syncLink(hovered, event);
    const onBlur = () => syncLink(hovered, null);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  if (!navigation.enabled) return { options: {}, onContextMenuCapture: () => false };
  return {
    /** Code view options; they turn on per-token hit testing only while a server is set up. */
    options: {
      onTokenClick: (token: CodeToken, event: MouseEvent, context?: Context) => {
        if (!isCodeNavigationClick(event)) return;
        const query = queryFor(token, context);
        if (!query) return;
        event.preventDefault();
        if (query === "outside") {
          navigation.explainOutside();
          return;
        }
        const current = hovered.current;
        const prefetch =
          current?.token.tokenElement === token.tokenElement ? current.definition : undefined;
        void (async () => {
          const prefetched = await prefetch;
          if (prefetched && hasDefinition(prefetched)) {
            await navigation.present("definition", prefetched, event);
          } else await navigation.navigate("definition", query, event);
        })();
      },
      onTokenEnter: (token: CodeToken, event: PointerEvent, context?: Context) => {
        hovered.current = {
          token,
          query: queryFor(token, context),
          lookup: (query) => navigation.lookup("definition", query),
          held: false,
        };
        syncLink(hovered, event);
      },
      onTokenLeave: () => {
        if (hovered.current) styleLink(hovered.current.token, false);
        hovered.current = null;
      },
    },
    /** Shows the lookups for a right-clicked symbol; true when it handled the event. */
    onContextMenuCapture: (event: MouseEvent) => {
      const current = hovered.current;
      if (!current || !event.composedPath().includes(current.token.tokenElement)) return false;
      const { query } = current;
      if (query === null || query === "outside") return false;
      event.preventDefault();
      void navigation.showMenu(query, event);
      return true;
    },
  };
}
