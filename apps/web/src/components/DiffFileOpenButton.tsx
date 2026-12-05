import { useGT } from "gt-react";
import { ExternalLinkIcon } from "lucide-react";
import { Button } from "./ui/button";
import { SharedTooltipTrigger } from "./ui/shared-tooltip";

export function DiffFileOpenButton({ onOpen }: { onOpen: () => void }) {
  const gt = useGT();
  return (
    <SharedTooltipTrigger
      render={
        <Button
          size="icon-micro"
          variant="ghost-muted"
          aria-label={gt`Open file`}
          onClick={onOpen}
        />
      }
      label={<p>{gt`Open file`}</p>}
    >
      <ExternalLinkIcon className="size-3" />
    </SharedTooltipTrigger>
  );
}
