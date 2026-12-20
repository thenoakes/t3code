// Fork: Nexus features someone turns on for their own setup. Each section leads with the
// feature's switch, and its settings show only while it is on.
import { useGT } from "gt-react";

import { BrowserBreakpointsListRow, BrowserBreakpointsSwitchRow } from "./BrowserCompareSettings";
import { CodeNavigationSettingsRow, CodeNavigationSwitchRow } from "./CodeNavigationSettings";
import { FolderEnvironmentSwitchRow } from "./FolderEnvironmentSettings";
import {
  ServerHubCommandRow,
  ServerHubIdentityRow,
  ServerHubMarksRow,
  ServerHubSwitchRow,
  ServerHubUrlRow,
} from "./ServerHubSettings";
import { SettingsPageContainer, SettingsSection } from "./settingsLayout";
import { SignInChecksListRow, SignInChecksSwitchRow } from "./SignInChecksSettings";
import { TabHeadersListRow, TabHeadersSwitchRow } from "./TabHeadersSettings";

export function OptionalFeaturesSettingsPanel() {
  const gt = useGT();
  return (
    <SettingsPageContainer>
      <SettingsSection id="code-navigation-section" title={gt`Code navigation`}>
        <CodeNavigationSwitchRow />
        <CodeNavigationSettingsRow />
      </SettingsSection>
      <SettingsSection id="folder-environments-section" title={gt`Folder environments`}>
        <FolderEnvironmentSwitchRow />
      </SettingsSection>
      <SettingsSection id="server-hub-section" title={gt`Server hub`}>
        <ServerHubSwitchRow />
        <ServerHubUrlRow />
        <ServerHubCommandRow />
        <ServerHubIdentityRow />
        <ServerHubMarksRow />
      </SettingsSection>
      <SettingsSection id="tab-headers-section" title={gt`Tab headers`}>
        <TabHeadersSwitchRow />
        <TabHeadersListRow />
      </SettingsSection>
      <SettingsSection id="sign-in-checks-section" title={gt`Sign-in checks`}>
        <SignInChecksSwitchRow />
        <SignInChecksListRow />
      </SettingsSection>
      <SettingsSection id="browser-breakpoints-section" title={gt`Breakpoints`}>
        <BrowserBreakpointsSwitchRow />
        <BrowserBreakpointsListRow />
      </SettingsSection>
    </SettingsPageContainer>
  );
}
