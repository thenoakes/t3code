// Fork: Nexus's own services, grouped by where server.ts can build them, so a new one joins a group
// here instead of adding wiring there. Layers are shared by reference: use these, never a copy.
import * as Layer from "effect/Layer";

import * as FolderEnvironment from "../folderEnvironment/FolderEnvironment.ts";
import * as GitGraph from "../gitGraph/GitGraph.ts";
import * as GithubRuns from "../githubRuns/GithubRuns.ts";
import * as LanguageServerManager from "../languageServer/LanguageServerManager.ts";
import * as ProcessRunner from "../processRunner.ts";
import * as RepoCleanup from "../repoCleanup/RepoCleanup.ts";
import * as MemoryReports from "../resourceTelemetry/MemoryReports.ts";
import * as ServerHub from "../serverHub/ServerHub.ts";
import * as SignInChecks from "../signInChecks/SignInChecks.ts";

/** On its own because creating a worktree needs it too. */
export const layerServerHub = ServerHub.layer;

/** Need only server settings and resource telemetry. */
export const layerDiagnostics = Layer.mergeAll(MemoryReports.layer, SignInChecks.layer);

/** Need git, known workspaces, source control or pull requests. */
export const layerVcs = Layer.mergeAll(
  GitGraph.layer.pipe(Layer.provide(GitGraph.layerWriter)),
  GithubRuns.layer,
  RepoCleanup.layer,
);

/**
 * Read by agents and terminals, so they sit just above server settings. Language servers read
 * folder environments optionally: the types would not notice if that were no longer provided.
 */
export const layerSettingsReaders = LanguageServerManager.layer.pipe(
  Layer.provideMerge(FolderEnvironment.layer.pipe(Layer.provide(ProcessRunner.layer))),
);
