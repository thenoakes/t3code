// Fork: pushes a local branch from the Git graph, with force-with-lease for rewritten history.
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
  type AtomCommandResult,
} from "@t3tools/client-runtime/state/runtime";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import { part, plural, T, useGT, useMessages, Var } from "gt-react";
import { TriangleAlertIcon } from "lucide-react";
import { useId, useState } from "react";

import { gitGraphEnvironment } from "~/state/gitGraph";
import { useEnvironmentQuery } from "~/state/query";
import { useAtomCommand } from "~/state/use-atom-command";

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
import { Label } from "../ui/label";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Spinner } from "../ui/spinner";

/** What Git said went wrong, rather than the panel's wrapper around it. */
export function gitGraphFailureDetail(
  result: AtomCommandResult<unknown, unknown>,
  resolve: Parameters<typeof thrownErrorMessage>[1],
): string | null {
  if (isAtomCommandInterrupted(result) || result._tag !== "Failure") return null;
  const error = squashAtomCommandFailure(result);
  if (typeof error === "object" && error !== null && "_tag" in error && "detail" in error) {
    if (error._tag === "GitGraphError" && typeof error.detail === "string") return error.detail;
  }
  return thrownErrorMessage(error, resolve);
}

export function GitGraphPushDialog(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly branch: string;
  readonly onClose: () => void;
  readonly onPushed: (target: string) => void;
}) {
  const { environmentId, cwd, branch } = props;
  const gt = useGT();
  const messages = useMessages();
  const id = useId();
  const [remote, setRemote] = useState<string | null>(null);
  const preview = useEnvironmentQuery(
    gitGraphEnvironment.pushPreview({
      environmentId,
      input: remote === null ? { cwd, branch } : { cwd, branch, remote },
    }),
    messages,
  );
  const push = useAtomCommand(gitGraphEnvironment.push, { reportFailure: false });
  const [forceWithLease, setForceWithLease] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const target = preview.data;
  const targetName = target?.remote == null ? "" : `${target.remote}/${target.remoteBranch}`;
  const upToDate = target?.remoteExists === true && target.ahead === 0 && target.behind === 0;

  const submit = async () => {
    if (!target?.remote || pushing) return;
    setPushing(true);
    setError(null);
    const result = await push({
      environmentId,
      input: {
        cwd,
        branch,
        remote: target.remote,
        remoteBranch: target.remoteBranch,
        forceWithLease,
      },
    });
    setPushing(false);
    if (result._tag === "Success") return props.onPushed(targetName);
    setError(gitGraphFailureDetail(result, messages) ?? gt`The push failed.`);
    preview.refresh();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pushing) props.onClose();
      }}
    >
      <DialogPopup className="sm:max-w-md">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              <T>
                Push{" "}
                <span className="font-mono">
                  <Var>{branch}</Var>
                </span>
              </T>
            </DialogTitle>
            {target?.remote ? (
              <DialogDescription>
                {target.remoteExists
                  ? gt`Updates ${{ target: targetName }}.`
                  : gt`Creates ${{ target: targetName }}.`}
              </DialogDescription>
            ) : null}
          </DialogHeader>
          <DialogPanel>
            {target === null ? (
              <div className="flex min-h-16 items-center justify-center text-muted-foreground text-sm">
                {preview.error ?? <Spinner size="md" tone="muted" />}
              </div>
            ) : target.remote === null ? (
              <p className="text-muted-foreground text-sm">
                <T>This repository has no remotes to push to.</T>
              </p>
            ) : (
              <div className="flex flex-col gap-4 text-sm">
                {target.remotes.length > 1 ? (
                  <div className="flex flex-col gap-2">
                    <Label htmlFor={`${id}-remote`}>
                      <T>Remote</T>
                    </Label>
                    <Select
                      value={target.remote}
                      onValueChange={(value) => {
                        if (typeof value === "string") setRemote(value);
                        setError(null);
                      }}
                    >
                      <SelectTrigger id={`${id}-remote`} className="min-w-0">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectPopup>
                        {target.remotes.map((name) => (
                          <SelectItem key={name} value={name}>
                            {name}
                          </SelectItem>
                        ))}
                      </SelectPopup>
                    </Select>
                  </div>
                ) : null}
                <p className="text-muted-foreground">
                  {!target.remoteExists
                    ? gt`${{ target: targetName }} does not exist yet, as of your last fetch.`
                    : upToDate
                      ? gt`Already up to date with ${{ target: targetName }}.`
                      : target.behind === 0
                        ? gt`${plural(
                            { count: target.ahead },
                            {
                              one: part`${{ count: target.ahead }} commit ahead of ${{ target: targetName }}.`,
                              other: part`${{ count: target.ahead }} commits ahead of ${{ target: targetName }}.`,
                            },
                          )}`
                        : gt`${{ ahead: target.ahead }} ahead and ${{ behind: target.behind }} behind ${{ target: targetName }}.`}
                </p>
                {target.behind > 0 ? (
                  <p className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-foreground">
                    <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-warning" />
                    <span>
                      <T>
                        The remote has commits this branch does not. A plain push will be rejected;
                        force with lease replaces them.
                      </T>
                    </span>
                  </p>
                ) : null}
                <label className="flex items-start gap-2">
                  <Checkbox
                    className="mt-0.5"
                    checked={forceWithLease}
                    onCheckedChange={(checked) => {
                      setForceWithLease(checked);
                      setError(null);
                    }}
                  />
                  <span className="flex flex-col gap-0.5">
                    <T>Force with lease</T>
                    <span className="text-muted-foreground text-xs">
                      <T>
                        Overwrites the remote branch, but only if it still matches your last fetch.
                      </T>
                    </span>
                  </span>
                </label>
                {error ? (
                  <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-destructive/10 px-3 py-2 font-mono text-destructive-foreground text-xs">
                    {error}
                  </pre>
                ) : null}
              </div>
            )}
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={pushing} onClick={props.onClose}>
              <T>Cancel</T>
            </Button>
            <Button
              type="submit"
              variant={forceWithLease ? "destructive" : "default"}
              disabled={!target?.remote || pushing || (upToDate && !forceWithLease)}
            >
              {pushing ? <Spinner size="sm" /> : null}
              {forceWithLease ? gt`Force push` : gt`Push`}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
