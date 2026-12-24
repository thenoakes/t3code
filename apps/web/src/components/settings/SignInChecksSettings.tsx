// Fork: the Sign-in checks optional feature. Commands that tell whether the user is still
// signed in to a tool agents rely on, with a banner over the composer when they are not.
import {
  SIGN_IN_CHECKS_MAX_COUNT,
  SignInCheckDefinition,
  type SignInCheckDefinition as SignInCheck,
} from "@t3tools/contracts/signInChecks";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { MoreVertical, PlusIcon } from "lucide-react";
import { useState } from "react";

import { randomUUID } from "../../lib/utils";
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
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { ScopedSwitch } from "./ScopedSwitch";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

const decodeCheck = Schema.decodeUnknownOption(SignInCheckDefinition);

export function SignInChecksSwitchRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("sign-in-checks")}
      settingKeys={["signInChecksEnabled"]}
      description={gt`Warn above the composer when you are signed out of a tool agents need, such as gcloud. Each check runs on this server when you come back to the app, at most every 15 minutes.`}
      control={
        <ScopedSwitch
          settingKeys={["signInChecksEnabled"]}
          checked={settings.signInChecksEnabled}
          onCheckedChange={(checked) => updateSettings({ signInChecksEnabled: Boolean(checked) })}
          aria-label={gt`Sign-in checks`}
        />
      }
    />
  );
}

export function SignInChecksListRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const [editing, setEditing] = useState<{
    readonly check: SignInCheck;
    readonly isNew: boolean;
  } | null>(null);
  const checks = settings.signInChecks;
  const save = (next: ReadonlyArray<SignInCheck>) => updateSettings({ signInChecks: next });

  if (!settings.signInChecksEnabled) return null;
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("sign-in-check-list")}
      settingKeys={["signInChecks"]}
      description={gt`A check passes when its command exits with 0. Signing in runs the sign-in command in the thread's terminal.`}
      control={
        <Button
          size="sm"
          variant="outline"
          disabled={checks.length >= SIGN_IN_CHECKS_MAX_COUNT}
          onClick={() =>
            setEditing({
              check: { id: randomUUID(), name: "", checkCommand: "", signInCommand: "" },
              isNew: true,
            })
          }
        >
          <PlusIcon className="size-3.5" /> <T>Add check</T>
        </Button>
      }
    >
      {checks.length > 0 ? (
        <ul className="mb-2 mt-1 divide-y divide-border/60 rounded-lg border border-border/60">
          {checks.map((check) => (
            <li key={check.id} className="flex items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{check.name}</p>
                <p className="truncate font-mono text-muted-foreground text-xs">
                  {check.checkCommand}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setEditing({ check, isNew: false })}
              >
                <T>Edit</T>
              </Button>
              <Menu>
                <MenuTrigger
                  render={<Button size="icon-sm" variant="ghost-muted" aria-label={gt`More`} />}
                >
                  <MoreVertical />
                </MenuTrigger>
                <MenuPopup align="end">
                  <MenuItem
                    variant="destructive"
                    onClick={() => save(checks.filter((candidate) => candidate.id !== check.id))}
                  >
                    {gt({ context: "verb, removes a sign-in check" })`Remove`}
                  </MenuItem>
                </MenuPopup>
              </Menu>
            </li>
          ))}
        </ul>
      ) : null}
      {editing ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
        >
          <DialogPopup>
            <SignInCheckEditorForm
              key={editing.check.id}
              check={editing.check}
              isNew={editing.isNew}
              onSave={(saved) => {
                save(
                  editing.isNew
                    ? [...checks, saved]
                    : checks.map((candidate) => (candidate.id === saved.id ? saved : candidate)),
                );
                setEditing(null);
              }}
              onClose={() => setEditing(null)}
            />
          </DialogPopup>
        </Dialog>
      ) : null}
    </SettingsRow>
  );
}

function SignInCheckEditorForm({
  check,
  isNew,
  onSave,
  onClose,
}: {
  check: SignInCheck;
  isNew: boolean;
  onSave: (check: SignInCheck) => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const [draft, setDraft] = useState({
    name: check.name,
    checkCommand: check.checkCommand,
    signInCommand: check.signInCommand,
  });
  const parsed = decodeCheck({
    id: check.id,
    name: draft.name.trim(),
    checkCommand: draft.checkCommand.trim(),
    signInCommand: draft.signInCommand.trim(),
  });
  const field = (key: keyof typeof draft) => ({
    value: draft[key],
    onChange: (event: { target: { value: string } }) => {
      const value = event.target.value;
      setDraft((current) => ({ ...current, [key]: value }));
    },
  });
  return (
    <form
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        if (Option.isSome(parsed)) onSave(parsed.value);
      }}
    >
      <DialogHeader>
        <DialogTitle>{isNew ? gt`Add sign-in check` : gt`Edit sign-in check`}</DialogTitle>
        <DialogDescription>
          <T>Commands run in your login shell from your home folder.</T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <label className="block space-y-1.5 text-sm">
          <span>
            <T>Name</T>
          </span>
          <Input autoFocus required {...field("name")} placeholder="gcloud" />
        </label>
        <label className="block space-y-1.5 text-sm">
          <span>
            <T>Check command</T>
          </span>
          <Input
            required
            {...field("checkCommand")}
            // oxlint-disable-next-line t3code/no-untranslated-copy -- a shell command.
            placeholder="gcloud auth print-access-token"
            spellCheck={false}
          />
          <span className="block text-xs text-muted-foreground">
            <T>Exits with 0 while you are signed in.</T>
          </span>
        </label>
        <label className="block space-y-1.5 text-sm">
          <span>
            <T>Sign-in command</T>
          </span>
          <Input
            required
            {...field("signInCommand")}
            // oxlint-disable-next-line t3code/no-untranslated-copy -- a shell command.
            placeholder="gcloud auth login"
            spellCheck={false}
          />
        </label>
      </DialogPanel>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          <T>Cancel</T>
        </Button>
        <Button type="submit" disabled={Option.isNone(parsed)}>
          <T>Save check</T>
        </Button>
      </DialogFooter>
    </form>
  );
}
