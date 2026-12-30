// Fork: shown where upstream offers a command for a server it can't update itself.
import { T, useGT } from "gt-react";
import { CircleArrowUpIcon } from "lucide-react";

import { ManagedControl } from "./ManagedPolicy";
import { Button } from "./ui/button";

export function NexusCheckoutUpdateNote({ icon }: { icon: boolean }) {
  const gt = useGT();
  if (!icon) {
    return (
      <span className="text-muted-foreground text-xs">
        <T>Rebuild this server from its checkout to update it.</T>
      </span>
    );
  }
  const reason = gt`Rebuild this server from its checkout to update it.`;
  return (
    <ManagedControl reason={reason}>
      <Button size="icon-xs" variant="ghost-muted" aria-label={reason} disabled>
        <CircleArrowUpIcon className="size-3.5" />
      </Button>
    </ManagedControl>
  );
}
