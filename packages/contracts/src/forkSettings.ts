// Fork: the settings Nexus adds to the server's, spread into `ServerSettings` and
// `ServerSettingsPatch` in settings.ts so the upstream file carries one line for each.
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { BrowserBreakpoints, DEFAULT_BROWSER_BREAKPOINTS } from "./browserBreakpoints.ts";
import { LanguageServerConfigs } from "./languageServer.ts";
import {
  DEFAULT_SERVER_HUB_IDENTITY_MESSAGE_TYPE,
  DEFAULT_SERVER_HUB_URL,
  ServerHubMarks,
} from "./serverHub.ts";
import { SignInCheckDefinitions } from "./signInChecks.ts";
import { TabHeaderDefinitions } from "./tabHeaders.ts";

export const NexusServerSettingsFields = {
  /** Nexus tools → Server hub. Off does no hub work and hides its tab. */
  serverHubEnabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  /** The `type` the hub's identity page posts to its parent when done. */
  serverHubIdentityMessageType: Schema.String.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_SERVER_HUB_IDENTITY_MESSAGE_TYPE)),
  ),
  serverHubUrl: Schema.String.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_SERVER_HUB_URL)),
  ),
  /** A shell command that runs the hub. Set, the server starts it whenever the hub is unreachable and stops it on exit. */
  serverHubCommand: Schema.String.pipe(Schema.withDecodingDefault(Effect.succeed(""))),
  /** The letters and hue of each hub definition's tile, which the hub knows nothing about. */
  serverHubMarks: ServerHubMarks.pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  /** Nexus tools → Code navigation. Off ignores `languageServers` and hides the agent tool. */
  codeNavigationEnabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  /** Language servers for go-to-definition and find-references in code views. */
  languageServers: LanguageServerConfigs.pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  /** Nexus tools → Folder environments. Off captures nothing and hides the thread chip. */
  folderEnvironmentsEnabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(true))),
  /** Nexus tools → Tab headers. Off sends none of them and hides their chips. */
  tabHeadersEnabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  tabHeaders: TabHeaderDefinitions.pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  /** Nexus tools → Sign-in checks. Off runs none of them and hides their banners. */
  signInChecksEnabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  signInChecks: SignInCheckDefinitions.pipe(Schema.withDecodingDefault(Effect.succeed([]))),
  /** Nexus tools → Breakpoints, shown with the device toolbar. */
  browserBreakpointsEnabled: Schema.Boolean.pipe(Schema.withDecodingDefault(Effect.succeed(false))),
  browserBreakpoints: BrowserBreakpoints.pipe(
    Schema.withDecodingDefault(Effect.succeed(DEFAULT_BROWSER_BREAKPOINTS)),
  ),
};

// Lists are replaced whole, so removing an entry is leaving it out.
export const NexusServerSettingsPatchFields = {
  codeNavigationEnabled: Schema.optionalKey(Schema.Boolean),
  serverHubEnabled: Schema.optionalKey(Schema.Boolean),
  serverHubUrl: Schema.optionalKey(Schema.String),
  serverHubIdentityMessageType: Schema.optionalKey(Schema.String),
  serverHubCommand: Schema.optionalKey(Schema.String),
  serverHubMarks: Schema.optionalKey(ServerHubMarks),
  languageServers: Schema.optionalKey(LanguageServerConfigs),
  folderEnvironmentsEnabled: Schema.optionalKey(Schema.Boolean),
  tabHeadersEnabled: Schema.optionalKey(Schema.Boolean),
  tabHeaders: Schema.optionalKey(TabHeaderDefinitions),
  signInChecksEnabled: Schema.optionalKey(Schema.Boolean),
  signInChecks: Schema.optionalKey(SignInCheckDefinitions),
  browserBreakpointsEnabled: Schema.optionalKey(Schema.Boolean),
  browserBreakpoints: Schema.optionalKey(BrowserBreakpoints),
};
