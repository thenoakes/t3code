// Fork: the Server hub optional feature. A server hub is a local daemon that runs a project's dev
// servers; this page turns on its Dev clients tab and gives agents its MCP tools.
import {
  DEFAULT_SERVER_HUB_IDENTITY_MESSAGE_TYPE,
  DEFAULT_SERVER_HUB_URL,
  normalizeServerHubUrl,
  serverHubSettingsPatch,
} from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useState } from "react";

import { Input } from "../ui/input";
import { ScopedSwitch } from "./ScopedSwitch";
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
