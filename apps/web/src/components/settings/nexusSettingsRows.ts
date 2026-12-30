// Fork: the settings search rows for Nexus's own settings, spread into settingsSearch.ts in one
// line, so a new Nexus setting adds its row here.
import { msg } from "gt-react";

import type { SettingsSearchItem } from "./settingsSearch";

export const NEXUS_SETTINGS_ROWS = [
  {
    id: "code-navigation",
    title: msg("Code navigation"),
    to: "/settings/features",
    scope: "environment",
    searchTerms: [msg("optional feature go to definition find references lsp")],
  },
  {
    id: "folder-environments",
    title: msg("Folder environments"),
    to: "/settings/features",
    scope: "environment",
    searchTerms: [
      msg("optional feature version manager mise fnm nvm asdf node version path shell agents"),
    ],
  },
  {
    id: "server-hub",
    title: msg("Server hub"),
    to: "/settings/features",
    scope: "environment",
    searchTerms: [msg("optional feature dev servers dev clients start stop worktree preview mcp")],
  },
  {
    id: "server-hub-url",
    title: msg("Server hub URL"),
    to: "/settings/features",
    // Shown only while the hub is on, so search lands on the switch that turns it on.
    targetId: "server-hub",
    scope: "environment",
    searchTerms: [msg("hub address port localhost")],
  },
  {
    id: "server-hub-command",
    title: msg("Hub command"),
    to: "/settings/features",
    targetId: "server-hub",
    scope: "environment",
    searchTerms: [msg("hub start run daemon launch process")],
  },
  {
    id: "server-hub-identity",
    title: msg("Sign-in message type"),
    to: "/settings/features",
    targetId: "server-hub",
    scope: "environment",
    searchTerms: [msg("hub identity user sign in dialog postmessage")],
  },
  {
    id: "server-hub-marks",
    title: msg("Dev server tiles"),
    to: "/settings/features",
    targetId: "server-hub",
    scope: "environment",
    searchTerms: [msg("hub letters colour color icon monogram customise")],
  },
  {
    id: "tab-headers",
    title: msg("Tab headers"),
    to: "/settings/features",
    scope: "environment",
    searchTerms: [msg("optional feature request header variant feature flag browser tab")],
  },
  {
    id: "tab-header-list",
    title: msg("Tab header list"),
    to: "/settings/features",
    // Shown only while tab headers are on, so search lands on the switch that turns them on.
    targetId: "tab-headers",
    scope: "environment",
    searchTerms: [msg("custom headers hosts keyword icon")],
  },
  {
    id: "sign-in-checks",
    title: msg("Sign-in checks"),
    to: "/settings/features",
    scope: "environment",
    searchTerms: [msg("optional feature signed out login auth gcloud expired banner")],
  },
  {
    id: "sign-in-check-list",
    title: msg("Sign-in check list"),
    to: "/settings/features",
    // Shown only while sign-in checks are on, so search lands on the switch that turns them on.
    targetId: "sign-in-checks",
    scope: "environment",
    searchTerms: [msg("check command sign-in command")],
  },
  {
    id: "browser-breakpoints",
    title: msg("Breakpoints"),
    to: "/settings/features",
    scope: "environment",
    searchTerms: [msg("optional feature responsive css media query viewport width device toolbar")],
  },
  {
    id: "browser-breakpoint-list",
    title: msg("Breakpoint list"),
    to: "/settings/features",
    // Shown only while breakpoints are on, so search lands on the switch that turns them on.
    targetId: "browser-breakpoints",
    scope: "environment",
    searchTerms: [msg("custom css breakpoints min width sm md lg xl")],
  },
  {
    id: "language-servers",
    title: msg("Language servers"),
    to: "/settings/features",
    // Shown only while code navigation is on, so search lands on the switch that turns it on.
    targetId: "code-navigation",
    scope: "environment",
    searchTerms: [
      msg(
        "code navigation lsp go to definition find references symbol typescript gopls rust python swift sourcekit",
      ),
    ],
  },
  {
    id: "browser-devtools-shortcut",
    title: msg("Developer Tools shortcut opens browser DevTools"),
    to: "/settings/browser",
    searchTerms: [msg("inspect element devtools cmd option i keyboard shortcut web inspector")],
  },
  {
    id: "pull-requests-open-as-draft",
    title: msg("Open pull requests as drafts"),
    to: "/settings/source-control",
    scope: "project-defaults",
    searchTerms: [msg("pull request draft ready for review create open default")],
  },
] as const satisfies ReadonlyArray<SettingsSearchItem>;
