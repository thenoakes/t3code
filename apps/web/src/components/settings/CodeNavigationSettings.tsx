// Fork: Nexus code navigation. The language servers that answer go-to-definition and
// find-references in code views.
import { LanguageServerConfig } from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { ChevronDownIcon, MoreVertical, PlusIcon } from "lucide-react";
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
import { Switch } from "../ui/switch";
import { LANGUAGE_SERVER_PRESETS } from "./codeNavigationPresets";
import { ScopedSwitch } from "./ScopedSwitch";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

const decodeServer = Schema.decodeUnknownOption(LanguageServerConfig);
const words = (text: string) => text.split(/[\s,]+/).filter(Boolean);

/** A server from the editor's fields, or none while a field is invalid. */
export function parseLanguageServerDraft(
  base: LanguageServerConfig,
  draft: { name: string; command: string; args: string; extensions: string },
): Option.Option<LanguageServerConfig> {
  return decodeServer({
    ...base,
    name: draft.name.trim(),
    command: draft.command.trim(),
    args: words(draft.args),
    fileExtensions: words(draft.extensions).map(
      (extension) => `${extension.startsWith(".") ? "" : "."}${extension.toLowerCase()}`,
    ),
  });
}

export function CodeNavigationSwitchRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      nexus
      serverScoped
      {...searchableSetting("code-navigation")}
      settingKeys={["codeNavigationEnabled"]}
      description={gt`Go to a symbol's definition or find its references from code views, and let agents in a thread do the same. While off, no language server runs.`}
      control={
        <ScopedSwitch
          settingKeys={["codeNavigationEnabled"]}
          checked={settings.codeNavigationEnabled}
          onCheckedChange={(checked) => updateSettings({ codeNavigationEnabled: Boolean(checked) })}
          aria-label={gt`Code navigation`}
        />
      }
    />
  );
}

export function CodeNavigationSettingsRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const [editing, setEditing] = useState<{
    readonly server: LanguageServerConfig;
    readonly isNew: boolean;
  } | null>(null);
  const servers = settings.languageServers;
  const save = (next: ReadonlyArray<LanguageServerConfig>) =>
    updateSettings({ languageServers: next });

  if (!settings.codeNavigationEnabled) return null;
  return (
    <SettingsRow
      nexus
      serverScoped
      {...searchableSetting("language-servers")}
      settingKeys={["languageServers"]}
      description={gt`Cmd-click (Ctrl-click) a symbol in the Diff, pull request and file tabs to go to its definition, or find its references. Each server runs in the thread's workspace, from the project's node_modules when it has its own copy.`}
      control={
        <Menu>
          <MenuTrigger render={<Button size="sm" variant="outline" />}>
            <PlusIcon className="size-3.5" /> <T>Add server</T>
            <ChevronDownIcon className="size-3.5" />
          </MenuTrigger>
          <MenuPopup align="end">
            {LANGUAGE_SERVER_PRESETS.map((preset) => (
              <MenuItem
                key={preset.id}
                disabled={servers.some((server) => server.id === preset.id)}
                onClick={() => setEditing({ server: preset, isNew: true })}
              >
                {preset.name}
              </MenuItem>
            ))}
            <MenuItem
              onClick={() =>
                setEditing({
                  server: {
                    id: randomUUID(),
                    name: "",
                    enabled: true,
                    command: "",
                    args: [],
                    fileExtensions: [],
                  },
                  isNew: true,
                })
              }
            >
              <T>Other language server…</T>
            </MenuItem>
          </MenuPopup>
        </Menu>
      }
    >
      {servers.length > 0 ? (
        <ul className="mb-2 mt-1 divide-y divide-border/60 rounded-lg border border-border/60">
          {servers.map((server) => (
            <li key={server.id} className="flex items-center gap-3 px-3 py-2.5">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm">{server.name}</p>
                <p className="truncate font-mono text-xs text-muted-foreground">
                  {[server.command, ...server.args].join(" ")} · {server.fileExtensions.join(" ")}
                </p>
              </div>
              <Switch
                checked={server.enabled}
                onCheckedChange={(checked) =>
                  save(
                    servers.map((candidate) =>
                      candidate.id === server.id
                        ? { ...candidate, enabled: Boolean(checked) }
                        : candidate,
                    ),
                  )
                }
                aria-label={gt`Use ${{ name: server.name }}`}
              />
              <Button
                size="sm"
                variant="outline"
                onClick={() => setEditing({ server, isNew: false })}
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
                    onClick={() => save(servers.filter((candidate) => candidate.id !== server.id))}
                  >
                    {gt({ context: "verb, removes a language server" })`Remove`}
                  </MenuItem>
                </MenuPopup>
              </Menu>
            </li>
          ))}
        </ul>
      ) : null}
      {editing ? (
        <LanguageServerEditor
          key={editing.server.id}
          server={editing.server}
          isNew={editing.isNew}
          onSave={(saved) => {
            save(
              editing.isNew
                ? [...servers, saved]
                : servers.map((candidate) => (candidate.id === saved.id ? saved : candidate)),
            );
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </SettingsRow>
  );
}

function LanguageServerEditor({
  server,
  isNew,
  onSave,
  onClose,
}: {
  server: LanguageServerConfig;
  isNew: boolean;
  onSave: (server: LanguageServerConfig) => void;
  onClose: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {/* The form owns the draft so a keystroke re-renders it, not the dialog chrome. */}
      <DialogPopup>
        <LanguageServerEditorForm server={server} isNew={isNew} onSave={onSave} onClose={onClose} />
      </DialogPopup>
    </Dialog>
  );
}

function LanguageServerEditorForm({
  server,
  isNew,
  onSave,
  onClose,
}: {
  server: LanguageServerConfig;
  isNew: boolean;
  onSave: (server: LanguageServerConfig) => void;
  onClose: () => void;
}) {
  const gt = useGT();
  const [draft, setDraft] = useState({
    name: server.name,
    command: server.command,
    args: server.args.join(" "),
    extensions: server.fileExtensions.join(" "),
  });
  const parsed = parseLanguageServerDraft(server, draft);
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
        <DialogTitle>{isNew ? gt`Add language server` : gt`Edit language server`}</DialogTitle>
        <DialogDescription>
          <T>
            The command runs in the thread's workspace and is spoken to over standard input. Install
            the server yourself, in the project or on your PATH.
          </T>
        </DialogDescription>
      </DialogHeader>
      <DialogPanel>
        <label className="block space-y-1.5 text-sm">
          <span>
            <T>Name</T>
          </span>
          <Input autoFocus required {...field("name")} placeholder="Ruby" />
        </label>
        <label className="block space-y-1.5 text-sm">
          <span>
            <T>Command</T>
          </span>
          <Input required {...field("command")} placeholder="ruby-lsp" />
        </label>
        <label className="block space-y-1.5 text-sm">
          <span>
            <T>Arguments</T>
          </span>
          <Input {...field("args")} placeholder="--stdio" />
          <span className="block text-xs text-muted-foreground">
            <T>Separated by spaces.</T>
          </span>
        </label>
        <label className="block space-y-1.5 text-sm">
          <span>
            <T>File extensions</T>
          </span>
          {/* oxlint-disable-next-line t3code/no-untranslated-copy -- file extensions are code. */}
          <Input required {...field("extensions")} placeholder=".rb .rake" />
          <span className="block text-xs text-muted-foreground">
            <T>The first enabled server that lists a file's extension answers for it.</T>
          </span>
        </label>
      </DialogPanel>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onClose}>
          <T>Cancel</T>
        </Button>
        <Button type="submit" disabled={Option.isNone(parsed)}>
          <T>Save server</T>
        </Button>
      </DialogFooter>
    </form>
  );
}
