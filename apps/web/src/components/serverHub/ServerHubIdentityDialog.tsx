// Fork: the hub's own page for choosing who a server signs in as, shown in a frame. The hub owns
// everything on it and posts a message to its parent when the user is done.
import { T, useGT } from "gt-react";
import { useEffect } from "react";

import { Button } from "../ui/button";
import { Dialog, DialogFooter, DialogHeader, DialogPopup, DialogTitle } from "../ui/dialog";

const FRAME_STYLE = { width: "100%", minWidth: 420, height: 600, border: 0 } as const;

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
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to the hub page's postMessage
  useEffect(() => {
    const listener = (event: MessageEvent) => {
      if (isIdentityDone(event, hubOrigin, messageType)) onClose(true);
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
        <iframe title={gt`Choose who the server signs in as`} src={chooseUrl} style={FRAME_STYLE} />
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
