// Fork: Nexus signs without T3's Clerk Associated Domains, which only trust T3's app. A Developer
// ID provisioning profile adds the in-app browser's passkeys. Hardened-runtime keys match
// renderMacPasskeyEntitlements in build-desktop-artifact.ts.
export interface ForkMacPasskeys {
  readonly teamId: string;
  readonly appId: string;
  readonly touchIdKeychainAccessGroup: string | undefined;
  readonly browserPasskeys: boolean;
}

export function renderForkMacEntitlements(passkeys: ForkMacPasskeys | undefined): string {
  const identity = passkeys
    ? `
    <key>com.apple.application-identifier</key>
    <string>${passkeys.teamId}.${passkeys.appId}</string>
    <key>com.apple.developer.team-identifier</key>
    <string>${passkeys.teamId}</string>`
    : "";
  const keychain = passkeys?.touchIdKeychainAccessGroup
    ? `
    <key>keychain-access-groups</key>
    <array>
      <string>${passkeys.touchIdKeychainAccessGroup}</string>
    </array>`
    : "";
  const browser = passkeys?.browserPasskeys
    ? `
    <key>com.apple.developer.web-browser.public-key-credential</key>
    <true/>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>${identity}${keychain}${browser}
    <key>com.apple.security.cs.allow-jit</key>
    <true/>
    <key>com.apple.security.cs.allow-unsigned-executable-memory</key>
    <true/>
    <key>com.apple.security.cs.disable-library-validation</key>
    <true/>
    <key>com.apple.security.automation.apple-events</key>
    <true/>
    <key>com.apple.security.device.camera</key>
    <true/>
    <key>com.apple.security.device.audio-input</key>
    <true/>
  </dict>
</plist>
`;
}
