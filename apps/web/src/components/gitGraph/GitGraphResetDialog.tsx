// Fork: resets the thread's checkout to a commit from the Git graph, soft, mixed or hard.
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { GitGraphResetMode } from "@t3tools/contracts/gitGraph";
import { part, plural, T, useGT, useMessages, Var } from "gt-react";
import { TriangleAlertIcon } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";

import { cn } from "~/lib/utils";
import { gitGraphEnvironment } from "~/state/gitGraph";
import { useEnvironmentQuery } from "~/state/query";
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
import { Spinner } from "../ui/spinner";
import { gitGraphFailureDetail } from "./GitGraphPushDialog";

const MODES: ReadonlyArray<{
  readonly mode: GitGraphResetMode;
  readonly key: string;
  readonly tone: string;
}> = [
  { mode: "soft", key: "S", tone: "border-success/50 bg-success/10 text-success" },
  { mode: "mixed", key: "M", tone: "border-warning/50 bg-warning/10 text-warning" },
  { mode: "hard", key: "H", tone: "border-destructive/50 bg-destructive/10 text-destructive" },
];

export interface GitGraphResetDone {
  readonly target: string;
  readonly previous: string;
  readonly mode: GitGraphResetMode;
  readonly branch: string | null;
}

export function GitGraphResetDialog(props: {
  readonly environmentId: EnvironmentId;
  readonly cwd: string;
  readonly hash: string;
  /** The thread's agent is mid-turn in this checkout. */
  readonly agentWorking: boolean;
  readonly onClose: () => void;
  readonly onReset: (done: GitGraphResetDone) => void;
}) {
  const { environmentId, cwd, hash } = props;
  const gt = useGT();
  const messages = useMessages();
  const preview = useEnvironmentQuery(
    gitGraphEnvironment.resetPreview({ environmentId, input: { cwd, target: hash } }),
    messages,
  );
  const reset = useAtomCommand(gitGraphEnvironment.reset, { reportFailure: false });
  const [mode, setMode] = useState<GitGraphResetMode>("mixed");
  const modesRef = useRef<HTMLDivElement>(null);
  const modeButton = (value: GitGraphResetMode) =>
    modesRef.current?.querySelector<HTMLElement>(`[data-mode="${value}"]`) ?? null;
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const info = preview.data;
  const shortHash = hash.slice(0, 7);

  const submit = async () => {
    if (!info || resetting) return;
    setResetting(true);
    setError(null);
    const result = await reset({
      environmentId,
      input: { cwd, target: hash, mode, expectedHead: info.head },
    });
    setResetting(false);
    if (result._tag === "Success") {
      return props.onReset({ target: hash, previous: info.head, mode, branch: info.branch });
    }
    setError(gitGraphFailureDetail(result, messages) ?? gt`The reset failed.`);
    preview.refresh();
  };

  const describe = (value: GitGraphResetMode): { title: string; detail: ReactNode } => {
    switch (value) {
      case "soft":
        return {
          title: gt`Soft`,
          detail: <T>Keeps your files, with the undone commits' changes staged.</T>,
        };
      case "mixed":
        return {
          title: gt`Mixed`,
          detail: <T>Keeps your files, with the undone commits' changes unstaged.</T>,
        };
      case "hard":
        return {
          title: gt`Hard`,
          detail:
            info && info.changedFiles > 0 ? (
              <span className="text-destructive-foreground">
                {gt`${plural(
                  { count: info.changedFiles },
                  {
                    one: part`Discards uncommitted changes to ${{ count: info.changedFiles }} file.`,
                    other: part`Discards uncommitted changes to ${{ count: info.changedFiles }} files.`,
                  },
                )}`}
              </span>
            ) : (
              <T>Makes your files match the commit. You have no uncommitted changes to lose.</T>
            ),
        };
    }
  };

  const warnings: ReactNode[] = [];
  if (props.agentWorking) {
    warnings.push(<T key="agent">This thread's agent is working in this checkout right now.</T>);
  }
  if (info && info.unreferenced > 0) {
    warnings.push(
      <span key="unreferenced">
        {gt`${plural(
          { count: info.unreferenced },
          {
            one: part`${{ count: info.unreferenced }} commit will be on no branch or tag; Undo or the reflog can still bring it back.`,
            other: part`${{ count: info.unreferenced }} commits will be on no branch or tag; Undo or the reflog can still bring them back.`,
          },
        )}`}
      </span>,
    );
  }
  if (info && info.pushed > 0) {
    warnings.push(
      <T key="pushed">
        The upstream already has commits this removes, so pushing will need force.
      </T>,
    );
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !resetting) props.onClose();
      }}
    >
      {/* The chosen mode takes focus, so Enter resets with it. */}
      <DialogPopup className="sm:max-w-md" initialFocus={() => modeButton(mode) ?? true}>
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          onKeyDown={(event) => {
            if (event.metaKey || event.ctrlKey || event.altKey) return;
            const picked = MODES.find((entry) => entry.key === event.key.toUpperCase());
            if (picked) {
              event.preventDefault();
              setMode(picked.mode);
              setError(null);
              modeButton(picked.mode)?.focus();
            } else if (
              event.key === "Enter" &&
              event.target instanceof HTMLElement &&
              event.target.getAttribute("role") === "radio"
            ) {
              event.preventDefault();
              void submit();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {info?.branch ? (
                <T>
                  Reset{" "}
                  <span className="font-mono">
                    <Var>{info.branch}</Var>
                  </span>
                </T>
              ) : (
                <T>Reset HEAD</T>
              )}
            </DialogTitle>
            <DialogDescription>
              {info && info.leftBehind > 0
                ? gt`${plural(
                    { count: info.leftBehind },
                    {
                      one: part`Moves it to ${{ hash: shortHash }}, undoing ${{ count: info.leftBehind }} commit.`,
                      other: part`Moves it to ${{ hash: shortHash }}, undoing ${{ count: info.leftBehind }} commits.`,
                    },
                  )}`
                : gt`Moves it to ${{ hash: shortHash }}.`}
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <div className="flex flex-col gap-3 text-sm">
              <div
                ref={modesRef}
                role="radiogroup"
                aria-label={gt`Reset mode`}
                className="flex flex-col gap-1.5"
              >
                {MODES.map((entry) => {
                  const selected = entry.mode === mode;
                  const { title, detail } = describe(entry.mode);
                  return (
                    <button
                      key={entry.mode}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      aria-keyshortcuts={entry.key}
                      data-mode={entry.mode}
                      tabIndex={selected ? 0 : -1}
                      className={cn(
                        "flex items-start gap-3 rounded-md border px-3 py-2 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                        selected ? entry.tone : "border-transparent hover:bg-accent/50",
                      )}
                      onClick={() => {
                        setMode(entry.mode);
                        setError(null);
                      }}
                    >
                      <kbd
                        className={cn(
                          "mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded border font-medium font-sans text-xs",
                          entry.tone,
                        )}
                      >
                        {entry.key}
                      </kbd>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="font-medium text-foreground">{title}</span>
                        <span className="text-muted-foreground text-xs">{detail}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              {info === null ? (
                <div className="flex min-h-8 items-center justify-center text-muted-foreground">
                  {preview.error ?? <Spinner size="sm" tone="muted" />}
                </div>
              ) : null}
              {warnings.length > 0 ? (
                <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/10 px-3 py-2 text-foreground">
                  <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-warning" />
                  <div className="flex flex-col gap-1">{warnings}</div>
                </div>
              ) : null}
              {error ? (
                <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-destructive/10 px-3 py-2 font-mono text-destructive-foreground text-xs">
                  {error}
                </pre>
              ) : null}
            </div>
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={resetting} onClick={props.onClose}>
              <T>Cancel</T>
            </Button>
            <Button
              type="submit"
              variant={mode === "hard" ? "destructive" : "default"}
              disabled={!info || resetting}
            >
              {resetting ? <Spinner size="sm" /> : null}
              {mode === "hard"
                ? gt`Hard reset`
                : mode === "soft"
                  ? gt`Soft reset`
                  : gt`Mixed reset`}
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
