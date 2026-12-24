// Fork: chooses the letters and hue of one hub definition's tile.
import { SERVER_HUB_MARK_LETTERS_MAX, type ServerHubMark } from "@t3tools/contracts/serverHub";
import { T, useGT } from "gt-react";
import { CheckIcon, HashIcon } from "lucide-react";
import { useState } from "react";

import { cn } from "~/lib/utils";

import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { ServerMark, markStyle } from "./ServerHubMark";
import {
  SERVER_HUB_MARK_HUES,
  normalizeMarkLetters,
  serverHue,
  serverMonogram,
  withServerMark,
} from "./serverHub.logic";

export function ServerHubMarkDialog(props: {
  readonly definitionKey: string;
  readonly name: string;
  readonly marks: ReadonlyArray<ServerHubMark>;
  readonly onSave: (marks: ReadonlyArray<ServerHubMark>) => void;
  readonly onClose: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogPopup className="max-w-sm">
        <MarkForm {...props} />
      </DialogPopup>
    </Dialog>
  );
}

function MarkForm(props: {
  readonly definitionKey: string;
  readonly name: string;
  readonly marks: ReadonlyArray<ServerHubMark>;
  readonly onSave: (marks: ReadonlyArray<ServerHubMark>) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const saved = props.marks.find((entry) => entry.definition === props.definitionKey);
  const [letters, setLetters] = useState(saved?.letters ?? "");
  const [hue, setHue] = useState<number | null>(saved?.hue ?? null);
  const autoLetters = serverMonogram(props.name);
  const autoHue = serverHue(props.definitionKey);
  const preview = { letters: letters || autoLetters, hue: hue ?? autoHue };
  const custom = letters !== "" || hue !== null;
  const hueNames: Record<(typeof SERVER_HUB_MARK_HUES)[number], string> = {
    25: gt`Red`,
    55: gt`Orange`,
    95: gt`Yellow`,
    145: gt`Green`,
    175: gt`Teal`,
    210: gt`Cyan`,
    250: gt`Blue`,
    285: gt`Violet`,
    320: gt`Magenta`,
    355: gt`Pink`,
  };

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSave(withServerMark(props.marks, props.definitionKey, { letters, hue }));
      }}
    >
      <DialogHeader>
        <DialogTitle>{gt`Customise ${{ name: props.name }}`}</DialogTitle>
        <DialogDescription>
          <T>How this server's tile looks in Nexus. The hub isn't changed.</T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <div className="flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <ServerMark mark={preview} size="lg" />
            <label className="min-w-0 flex-1 space-y-1.5 text-sm">
              <span>
                <T>Letters</T>
              </span>
              <Input
                size="sm"
                value={letters}
                placeholder={autoLetters}
                maxLength={SERVER_HUB_MARK_LETTERS_MAX}
                spellCheck={false}
                autoComplete="off"
                aria-label={gt`Letters`}
                onChange={(event) => setLetters(normalizeMarkLetters(event.target.value))}
              />
            </label>
          </div>
          <fieldset className="space-y-1.5 text-sm">
            <legend className="pb-1.5">
              <T>Colour</T>
            </legend>
            <div className="flex flex-wrap gap-1" role="radiogroup" aria-label={gt`Colour`}>
              <Swatch
                hue={autoHue}
                selected={hue === null}
                label={gt`Automatic`}
                onSelect={() => setHue(null)}
              >
                <HashIcon className="size-3.5" />
              </Swatch>
              {SERVER_HUB_MARK_HUES.map((option) => (
                <Swatch
                  key={option}
                  hue={option}
                  selected={hue === option}
                  label={hueNames[option]}
                  onSelect={() => setHue(option)}
                />
              ))}
            </div>
          </fieldset>
        </div>
      </DialogPanel>
      <DialogFooter>
        {custom ? (
          <Button
            type="button"
            variant="ghost"
            className="sm:mr-auto"
            onClick={() => {
              setLetters("");
              setHue(null);
            }}
          >
            <T>Reset</T>
          </Button>
        ) : null}
        <Button type="button" variant="ghost" onClick={props.onClose}>
          <T>Cancel</T>
        </Button>
        <Button type="submit">
          <T>Save</T>
        </Button>
      </DialogFooter>
    </form>
  );
}

function Swatch(props: {
  readonly hue: number;
  readonly selected: boolean;
  readonly label: string;
  readonly onSelect: () => void;
  readonly children?: React.ReactNode;
}) {
  // The automatic swatch is drawn like a tile; picked hues are solid so they're easy to compare.
  const style = props.children
    ? { backgroundColor: markStyle(props.hue).backgroundColor, color: markStyle(props.hue).color }
    : { backgroundColor: `oklch(0.66 0.15 ${props.hue})`, color: "white" };
  return (
    <SharedTooltipTrigger
      render={
        <button
          type="button"
          role="radio"
          aria-checked={props.selected}
          aria-label={props.label}
          style={style}
          onClick={props.onSelect}
          className={cn(
            "grid size-6 place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
            props.selected && "ring-2 ring-foreground/60 ring-inset",
          )}
        />
      }
      label={props.label}
    >
      {props.children ?? (props.selected ? <CheckIcon className="size-3.5" /> : null)}
    </SharedTooltipTrigger>
  );
}
