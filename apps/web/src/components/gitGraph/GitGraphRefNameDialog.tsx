// Fork: names a branch or tag to make at a commit from the Git graph, or a branch's new name.
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { T, useGT, useMessages } from "gt-react";
import { useId, useState } from "react";

import { gitGraphEnvironment } from "~/state/gitGraph";
import { useAtomCommand } from "~/state/use-atom-command";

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
import { Label } from "../ui/label";
import { Spinner } from "../ui/spinner";
import { gitGraphFailureDetail } from "./GitGraphPushDialog";

export type GitGraphRefNameRequest =
  | { readonly action: "create"; readonly kind: "branch" | "tag"; readonly hash: string }
  | { readonly action: "rename"; readonly from: string };

export function GitGraphRefNameDialog(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly request: GitGraphRefNameRequest;
  readonly onClose: () => void;
  readonly onDone: (name: string) => void;
}) {
  const { request } = props;
  const gt = useGT();
  const messages = useMessages();
  const id = useId();
  const runCreate = useAtomCommand(gitGraphEnvironment.createRef, { reportFailure: false });
  const runRename = useAtomCommand(gitGraphEnvironment.renameBranch, { reportFailure: false });
  const [name, setName] = useState(request.action === "rename" ? request.from : "");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isBranch = request.action === "rename" || request.kind === "branch";
  const unchanged =
    name.trim() === "" || (request.action === "rename" && name.trim() === request.from);

  const create = async () => {
    const trimmed = name.trim();
    if (unchanged || creating) return;
    setCreating(true);
    const { environmentId, cwd } = props;
    const result =
      request.action === "rename"
        ? await runRename({ environmentId, input: { cwd, from: request.from, to: trimmed } })
        : await runCreate({
            environmentId,
            input: { cwd, kind: request.kind, name: trimmed, target: request.hash },
          });
    setCreating(false);
    if (result._tag === "Success") return props.onDone(trimmed);
    setError(gitGraphFailureDetail(result, messages));
  };

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : props.onClose())}>
      <DialogPopup className="sm:max-w-md">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void create();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {request.action === "rename"
                ? gt`Rename branch`
                : request.kind === "branch"
                  ? gt`Create branch`
                  : gt`Create tag`}
            </DialogTitle>
            <DialogDescription>
              {request.action === "rename"
                ? gt`Renames ${{ branch: request.from }}, wherever it is checked out.`
                : request.kind === "branch"
                  ? gt`At commit ${{ hash: request.hash.slice(0, 7) }}. Your checkout stays where it is.`
                  : gt`A lightweight tag at commit ${{ hash: request.hash.slice(0, 7) }}.`}
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-2 text-sm">
              <Label htmlFor={`${id}-name`}>
                {isBranch ? <T>Branch name</T> : <T>Tag name</T>}
              </Label>
              <Input
                id={`${id}-name`}
                autoFocus
                onFocus={(event) => event.currentTarget.select()}
                spellCheck={false}
                autoComplete="off"
                value={name}
                onChange={(event) => {
                  setName(event.target.value);
                  setError(null);
                }}
              />
              {error ? (
                <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-destructive/10 px-3 py-2 font-mono text-destructive-foreground text-xs">
                  {error}
                </pre>
              ) : null}
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={creating} onClick={props.onClose}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={unchanged || creating}>
              {creating ? <Spinner size="sm" /> : null}
              {request.action === "rename" ? <T>Rename</T> : <T>Create</T>}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
