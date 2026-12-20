// Fork: Nexus folder environments.
import { useGT } from "gt-react";

import { ScopedSwitch } from "./ScopedSwitch";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";

export function FolderEnvironmentSwitchRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  return (
    <SettingsRow
      serverScoped
      {...searchableSetting("folder-environments")}
      settingKeys={["folderEnvironmentsEnabled"]}
      description={gt`Give agents and language servers the tool versions your shell picks in their folder, as version managers such as mise, fnm or nvm do. A chip in the thread header shows what the folder changes.`}
      control={
        <ScopedSwitch
          settingKeys={["folderEnvironmentsEnabled"]}
          checked={settings.folderEnvironmentsEnabled}
          onCheckedChange={(checked) =>
            updateSettings({ folderEnvironmentsEnabled: Boolean(checked) })
          }
          aria-label={gt`Folder environments`}
        />
      }
    />
  );
}
