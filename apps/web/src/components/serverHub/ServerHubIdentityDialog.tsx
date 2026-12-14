// Fork: the hub's own page for choosing who a server signs in as, shown in a frame. The hub owns
// everything on it and posts a message to its parent when the user is done.
import { T, useGT } from "gt-react";
import { useEffect, useState } from "react";

import { Button } from "../ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogPopup, DialogTitle } from "../ui/dialog";

const DEFAULT_FRAME_HEIGHT = 600;

const THEME_COLORS = {
  bg: "--background",
  card: "--card",
  text: "--popover-foreground",
  muted: "--muted-foreground",
  line: "--border",
  accent: "--success",
  bad: "--destructive",
  hover: "--accent",
} as const;

/**
 * The hub's embedded mode, themed to match. The frame can't read this page's CSS variables,
 * so they're resolved here and passed in the hash, which the hub page reads before painting.
 */
function embeddedChooseUrl(chooseUrl: string) {
  const url = new URL(chooseUrl);
  url.searchParams.set("embed", "");
  const probe = document.createElement("span");
  document.body.append(probe);
  const theme = new URLSearchParams();
  for (const [key, variable] of Object.entries(THEME_COLORS)) {
    probe.style.color = `var(${variable})`;
    theme.set(key, getComputedStyle(probe).color);
  }
  probe.remove();
  const root = getComputedStyle(document.documentElement);
  theme.set("radius", root.getPropertyValue("--radius").trim());
  theme.set("font", getComputedStyle(document.body).fontFamily);
  theme.set("scheme", document.documentElement.classList.contains("dark") ? "dark" : "light");
  url.hash = theme.toString();
  return url.toString();
}

/** The content height an embedded hub page posts, from the hub's own origin. */
function identityFrameHeight(
  event: Pick<MessageEvent, "origin" | "data">,
  hubOrigin: string,
  messageType: string,
) {
  const data: unknown = event.data;
  if (
    event.origin === hubOrigin &&
    typeof data === "object" &&
    data !== null &&
    "type" in data &&
    data.type === messageType &&
    "height" in data &&
    typeof data.height === "number" &&
    data.height > 0
  ) {
    return data.height;
  }
  return null;
}

/** A `type` and `done: true` posted by the hub's own origin; anything else is ignored. */
export function isIdentityDone(
  event: Pick<MessageEvent, "origin" | "data">,
  hubOrigin: string,
  messageType: string,
) {
  const data: unknown = event.data;
  return (
    event.origin === hubOrigin &&
    typeof data === "object" &&
    data !== null &&
    "type" in data &&
    data.type === messageType &&
    "done" in data &&
    data.done === true
  );
}

export function ServerHubIdentityDialog(props: {
  readonly chooseUrl: string;
  readonly messageType: string;
  readonly onClose: (changed: boolean) => void;
  readonly onOpenExternally: () => void;
}) {
  const gt = useGT();
  const { chooseUrl, messageType, onClose } = props;
  const hubOrigin = new URL(chooseUrl).origin;
  const [frameUrl] = useState(() => embeddedChooseUrl(chooseUrl));
  const [frameHeight, setFrameHeight] = useState(DEFAULT_FRAME_HEIGHT);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to the hub page's postMessage
  useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (isIdentityDone(event, hubOrigin, messageType)) onClose(true);
      const height = identityFrameHeight(event, hubOrigin, messageType);
      if (height !== null) setFrameHeight(height);
    };
    window.addEventListener("message", listener);
    return () => window.removeEventListener("message", listener);
  }, [hubOrigin, messageType, onClose]);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose(false);
      }}
    >
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>
            <T>Sign in as</T>
          </DialogTitle>
        </DialogHeader>
        <div className="px-6">
          {/* oxlint-disable-next-line react/iframe-missing-sandbox -- the hub's own sign-in page needs its scripts, storage and messages, and only loads from the hub URL the user configured. */}
          <iframe
            title={gt`Choose who the server signs in as`}
            src={frameUrl}
            className="block max-h-[65vh] w-full min-w-[420px] border-0"
            style={{ height: frameHeight }}
          />
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" onClick={props.onOpenExternally}>
            <T>Open in browser</T>
          </Button>
          <Button type="button" onClick={() => onClose(false)}>
            <T>Close</T>
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
