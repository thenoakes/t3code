// Fork: the options for starting a hub server: environment overrides, the install step, and an
// extra copy beside one already running.
import type { ServerHubDefinition, ServerHubStartInput } from "@t3tools/contracts/serverHub";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Textarea } from "../ui/textarea";
import { envToText, startOptionsRequest } from "./serverHub.logic";

type StartExtras = Pick<ServerHubStartInput, "env" | "install" | "another">;

export function ServerHubStartDialog(props: {
  readonly definitions: ReadonlyArray<ServerHubDefinition>;
  readonly onStart: (definition: ServerHubDefinition, extras: StartExtras) => void;
  readonly onClose: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <DialogPopup>
        <ServerHubStartForm {...props} />
      </DialogPopup>
    </Dialog>
  );
}

function ServerHubStartForm(props: {
  readonly definitions: ReadonlyArray<ServerHubDefinition>;
  readonly onStart: (definition: ServerHubDefinition, extras: StartExtras) => void;
  readonly onClose: () => void;
}) {
  const gt = useGT();
  const [key, setKey] = useState(props.definitions[0]?.key ?? "");
  const definition = props.definitions.find((candidate) => candidate.key === key);
  const [envText, setEnvText] = useState(envToText(definition?.env ?? {}));
  const [install, setInstall] = useState(true);
  const [another, setAnother] = useState(false);
  const notes = Object.entries(definition?.envNotes ?? {});

  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        if (definition) {
          props.onStart(definition, startOptionsRequest(definition, { envText, install, another }));
        }
      }}
    >
      <DialogHeader>
        <DialogTitle>
          <T>Start a dev server</T>
        </DialogTitle>
        <DialogDescription>
          <T>The hub chooses the port and signs the server in.</T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <label className="block space-y-1.5 text-sm">
          <span>
            <T>Server</T>
          </span>
          <Select
            value={key}
            onValueChange={(next) => {
              if (next === null) return;
              setKey(next);
              setEnvText(
                envToText(props.definitions.find((entry) => entry.key === next)?.env ?? {}),
              );
            }}
          >
            <SelectTrigger className="w-full" aria-label={gt`Server`}>
              <SelectValue>
                {(value: string | null) =>
                  props.definitions.find((entry) => entry.key === value)?.name ?? ""
                }
              </SelectValue>
            </SelectTrigger>
            <SelectPopup alignItemWithTrigger={false}>
              {props.definitions.map((entry) => (
                <SelectItem key={entry.key} hideIndicator value={entry.key}>
                  {entry.name}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </label>
        <label className="block space-y-1.5 text-sm">
          <span>
            <T>Environment</T>
          </span>
          <Textarea
            rows={4}
            value={envText}
            onChange={(event) => setEnvText(event.target.value)}
            // oxlint-disable-next-line t3code/no-untranslated-copy -- environment variables are code.
            placeholder="KEY=value"
            spellCheck={false}
          />
          {notes.length > 0 ? (
            <span className="block space-y-0.5 text-xs text-muted-foreground">
              {notes.map(([name, note]) => (
                <span key={name} className="block">
                  <span className="font-mono">{name}</span> {note}
                </span>
              ))}
            </span>
          ) : (
            <span className="block text-xs text-muted-foreground">
              <T>One KEY=value per line, on top of the defaults.</T>
            </span>
          )}
        </label>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={install} onCheckedChange={(checked) => setInstall(checked === true)} />
          <T>Install dependencies first</T>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={another} onCheckedChange={(checked) => setAnother(checked === true)} />
          <T>Start another copy, at its own address</T>
        </label>
      </DialogPanel>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={props.onClose}>
          <T>Cancel</T>
        </Button>
        <Button type="submit" disabled={!definition}>
          <T>Start</T>
        </Button>
      </DialogFooter>
    </form>
  );
}
