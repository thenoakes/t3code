// Fork: the Server hub optional feature. A server hub is a local daemon that runs a project's dev
// servers; this page turns on its Dev clients tab and gives agents its MCP tools.
import {
  DEFAULT_SERVER_HUB_IDENTITY_MESSAGE_TYPE,
  DEFAULT_SERVER_HUB_URL,
  normalizeServerHubUrl,
  serverHubSettingsPatch,
} from "@t3tools/contracts/serverHub";
import type { EnvironmentId } from "@t3tools/contracts/baseSchemas";
import type { UnifiedSettings } from "@t3tools/contracts/settings";
import { T, useGT } from "gt-react";
import { useState } from "react";

import { useEnvironmentQuery } from "~/state/query";
import { serverHubEnvironment } from "~/state/serverHub";

import { ServerMark } from "../serverHub/ServerHubMark";
import { ServerHubMarkDialog } from "../serverHub/ServerHubMarkDialog";
import { resolveServerMark, withServerMark } from "../serverHub/serverHub.logic";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { ScopedSwitch } from "./ScopedSwitch";
import { useSettingsScope } from "./SettingsScopeContext";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

export function ServerHubSwitchRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("server-hub")}
      settingKeys={["serverHubEnabled"]}
      description={gt`Start, stop and open a project's dev servers from a Dev clients tab, through a server hub running on this machine. Agents get the hub's tools as the server-hub MCP server.`}
      control={
        <ScopedSwitch
          settingKeys={["serverHubEnabled"]}
          checked={settings.serverHubEnabled}
          onCheckedChange={(checked) =>
            updateSettings(serverHubSettingsPatch(Boolean(checked), settings.serverHubUrl))
          }
          aria-label={gt`Server hub`}
        />
      }
    />
  );
}

export function ServerHubUrlRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const [draft, setDraft] = useState<string | null>(null);
  if (!settings.serverHubEnabled) return null;
  const value = draft ?? settings.serverHubUrl;
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    if (normalizeServerHubUrl(draft) !== settings.serverHubUrl) {
      updateSettings(serverHubSettingsPatch(true, draft));
    }
  };
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("server-hub-url")}
      settingKeys={["serverHubUrl"]}
      description={gt`Where the hub listens. The hub's dev servers open from there, so they work only on the machine it runs on.`}
      control={
        <Input
          className="w-full sm:w-64"
          size="sm"
          value={value}
          placeholder={DEFAULT_SERVER_HUB_URL}
          spellCheck={false}
          aria-label={gt`Server hub URL`}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
          }}
        />
      }
    />
  );
}

export function ServerHubCommandRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const [draft, setDraft] = useState<string | null>(null);
  if (!settings.serverHubEnabled) return null;
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    const next = draft.trim();
    if (next !== settings.serverHubCommand) updateSettings({ serverHubCommand: next });
  };
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("server-hub-command")}
      settingKeys={["serverHubCommand"]}
      description={gt`A shell command that runs the hub, from your home folder. Whenever nothing answers at the hub URL, the server runs it, and stops it when the server quits. Leave it empty to run the hub yourself.`}
      control={
        <Input
          className="w-full sm:w-64"
          size="sm"
          value={draft ?? settings.serverHubCommand}
          placeholder={gt`For example, pnpm --dir ~/my-hub start`}
          spellCheck={false}
          aria-label={gt`Hub command`}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
          }}
        />
      }
    />
  );
}

export function ServerHubIdentityRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const [draft, setDraft] = useState<string | null>(null);
  if (!settings.serverHubEnabled) return null;
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    const next = draft.trim() || DEFAULT_SERVER_HUB_IDENTITY_MESSAGE_TYPE;
    if (next !== settings.serverHubIdentityMessageType) {
      updateSettings({ serverHubIdentityMessageType: next });
    }
  };
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("server-hub-identity")}
      settingKeys={["serverHubIdentityMessageType"]}
      description={gt`The message the hub's sign-in page sends when the user is done, so the dialog can close. Set it to the one your hub sends.`}
      control={
        <Input
          className="w-full sm:w-64"
          size="sm"
          value={draft ?? settings.serverHubIdentityMessageType}
          placeholder={DEFAULT_SERVER_HUB_IDENTITY_MESSAGE_TYPE}
          spellCheck={false}
          aria-label={gt`Sign-in message type`}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
          }}
        />
      }
    />
  );
}

export function ServerHubMarksRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const environmentId = useSettingsScope().target?.environmentId ?? null;
  const [editing, setEditing] = useState<{ key: string; name: string } | null>(null);
  if (!settings.serverHubEnabled || environmentId === null) return null;
  const marks = settings.serverHubMarks;
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("server-hub-marks")}
      settingKeys={["serverHubMarks"]}
      description={gt`The letters and colour each dev server's tile shows, so servers are easy to tell apart. Nexus keeps these; the hub isn't changed.`}
    >
      <MarksList
        environmentId={environmentId}
        marks={marks}
        onEdit={setEditing}
        onRemove={(key) =>
          updateSettings({ serverHubMarks: withServerMark(marks, key, { letters: "", hue: null }) })
        }
      />
      {editing ? (
        <ServerHubMarkDialog
          definitionKey={editing.key}
          name={editing.name}
          marks={marks}
          onClose={() => setEditing(null)}
          onSave={(next) => {
            setEditing(null);
            updateSettings({ serverHubMarks: next });
          }}
        />
      ) : null}
    </SettingsRow>
  );
}

function MarksList(props: {
  readonly environmentId: EnvironmentId;
  readonly marks: UnifiedSettings["serverHubMarks"];
  readonly onEdit: (definition: { key: string; name: string }) => void;
  readonly onRemove: (key: string) => void;
}) {
  const gt = useGT();
  const state = useEnvironmentQuery(
    serverHubEnvironment.state({ environmentId: props.environmentId, input: {} }),
  ).data;
  const definitions = state?.status?.definitions ?? [];
  const listed = new Set(definitions.map((definition) => definition.key));
  const orphans = props.marks.filter((mark) => !listed.has(mark.definition));
  if (definitions.length === 0 && orphans.length === 0) {
    return (
      <p className="mb-2 text-xs text-muted-foreground">
        {state?.reachable === false
          ? gt`Start the hub to list its dev servers here.`
          : gt`The hub has no dev servers defined.`}
      </p>
    );
  }
  return (
    <ul className="mt-1 mb-2 divide-y divide-border/60 rounded-lg border border-border/60">
      {definitions.map((definition) => {
        const custom = props.marks.some((mark) => mark.definition === definition.key);
        return (
          <li key={definition.key} className="flex items-center gap-3 px-3 py-2">
            <ServerMark mark={resolveServerMark(props.marks, definition.key, definition.name)} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm">{definition.name}</p>
              <p className="truncate font-mono text-xs text-muted-foreground">
                {definition.key}
                {custom ? null : <span className="font-sans"> · {gt`automatic`}</span>}
              </p>
            </div>
            {custom ? (
              <Button size="sm" variant="ghost" onClick={() => props.onRemove(definition.key)}>
                <T>Reset</T>
              </Button>
            ) : null}
            <Button
              size="sm"
              variant="outline"
              onClick={() => props.onEdit({ key: definition.key, name: definition.name })}
            >
              <T>Customise</T>
            </Button>
          </li>
        );
      })}
      {orphans.map((mark) => (
        <li key={mark.definition} className="flex items-center gap-3 px-3 py-2">
          <ServerMark mark={resolveServerMark(props.marks, mark.definition, mark.definition)} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-mono text-sm">{mark.definition}</p>
            <p className="truncate text-xs text-muted-foreground">
              <T>No longer defined on the hub</T>
            </p>
          </div>
          <Button size="sm" variant="ghost" onClick={() => props.onRemove(mark.definition)}>
            {gt({ context: "verb, removes a dev server's tile settings" })`Remove`}
          </Button>
        </li>
      ))}
    </ul>
  );
}
