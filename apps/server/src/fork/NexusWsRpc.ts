// Fork: the handlers for every Nexus RPC (packages/contracts/src/forkRpc.ts), registered as one
// group beside upstream's, so a new Nexus RPC adds a line here and none to ws.ts.
import { NEXUS_RPCS, NEXUS_WS_METHODS } from "@t3tools/contracts/forkRpc";
import * as Effect from "effect/Effect";
import * as RpcGroup from "effect/rpc/RpcGroup";

import * as FolderEnvironment from "../folderEnvironment/FolderEnvironment.ts";
import * as GitGraph from "../gitGraph/GitGraph.ts";
import * as GithubRuns from "../githubRuns/GithubRuns.ts";
import * as LanguageServerManager from "../languageServer/LanguageServerManager.ts";
import * as RepoCleanup from "../repoCleanup/RepoCleanup.ts";
import * as MemoryReports from "../resourceTelemetry/MemoryReports.ts";
import * as ServerHub from "../serverHub/ServerHub.ts";
import * as SignInChecks from "../signInChecks/SignInChecks.ts";

// Handlers are matched to requests by method alone, so this group needs no copy of the
// middleware the server's own group carries.
const NexusWsRpcGroup = RpcGroup.make(...NEXUS_RPCS);

export const layer = NexusWsRpcGroup.toLayer(
  Effect.gen(function* () {
    const gitGraph = yield* GitGraph.GitGraph;
    const githubRuns = yield* GithubRuns.GithubRuns;
    const repoCleanup = yield* RepoCleanup.RepoCleanup;
    const serverHub = yield* ServerHub.ServerHub;
    const signInChecks = yield* SignInChecks.SignInChecks;
    const languageServers = yield* LanguageServerManager.LanguageServerManager;
    const memoryReports = yield* MemoryReports.MemoryReports;
    const folderEnvironment = yield* FolderEnvironment.FolderEnvironment;
    return NexusWsRpcGroup.of({
      [NEXUS_WS_METHODS.gitGraphLog]: (input) => gitGraph.log(input),
      [NEXUS_WS_METHODS.gitGraphCommitDetails]: (input) => gitGraph.commitDetails(input),
      [NEXUS_WS_METHODS.gitGraphSearch]: (input) => gitGraph.search(input),
      [NEXUS_WS_METHODS.gitGraphFetch]: (input) => gitGraph.fetch(input),
      [NEXUS_WS_METHODS.gitGraphPushPreview]: (input) => gitGraph.pushPreview(input),
      [NEXUS_WS_METHODS.gitGraphPush]: (input) => gitGraph.push(input),
      [NEXUS_WS_METHODS.gitGraphWorkingChanges]: (input) => gitGraph.workingChanges(input),
      [NEXUS_WS_METHODS.gitGraphCommitChanges]: (input) => gitGraph.commitChanges(input),
      [NEXUS_WS_METHODS.gitGraphStashChanges]: (input) => gitGraph.stashChanges(input),
      [NEXUS_WS_METHODS.gitGraphWatchRefs]: (input) => gitGraph.watchRefs(input),
      [NEXUS_WS_METHODS.gitGraphCreateRef]: (input) => gitGraph.createRef(input),
      [NEXUS_WS_METHODS.gitGraphRenameBranch]: (input) => gitGraph.renameBranch(input),
      [NEXUS_WS_METHODS.gitGraphDeleteRef]: (input) => gitGraph.deleteRef(input),
      [NEXUS_WS_METHODS.gitGraphResetPreview]: (input) => gitGraph.resetPreview(input),
      [NEXUS_WS_METHODS.gitGraphReset]: (input) => gitGraph.reset(input),
      [NEXUS_WS_METHODS.gitGraphStashes]: (input) => gitGraph.stashes(input),
      [NEXUS_WS_METHODS.gitGraphApplyStash]: (input) => gitGraph.applyStash(input),
      [NEXUS_WS_METHODS.gitGraphStashToWorktree]: (input) => gitGraph.stashToWorktree(input),
      [NEXUS_WS_METHODS.gitGraphDropStash]: (input) => gitGraph.dropStash(input),
      [NEXUS_WS_METHODS.gitGraphRestoreStash]: (input) => gitGraph.restoreStash(input),
      [NEXUS_WS_METHODS.githubRunsSubscribe]: (input) => githubRuns.watch(input),
      [NEXUS_WS_METHODS.githubRunsRefresh]: (_input) => githubRuns.refresh,
      [NEXUS_WS_METHODS.githubRunsJobs]: (input) => githubRuns.jobs(input),
      [NEXUS_WS_METHODS.githubRunsJobLog]: (input) => githubRuns.jobLog(input),
      [NEXUS_WS_METHODS.githubRunsRerun]: (input) => githubRuns.rerun(input),
      [NEXUS_WS_METHODS.repoCleanupScan]: (input) => repoCleanup.scan(input),
      [NEXUS_WS_METHODS.repoCleanupMeasure]: (input) => repoCleanup.measure(input),
      [NEXUS_WS_METHODS.repoCleanupDeleteBranch]: (input) => repoCleanup.deleteBranch(input),
      [NEXUS_WS_METHODS.serverHubSubscribe]: (_input) => serverHub.states,
      [NEXUS_WS_METHODS.serverHubRefresh]: (_input) => serverHub.refresh,
      [NEXUS_WS_METHODS.serverHubDefinitions]: (input) => serverHub.definitions(input),
      [NEXUS_WS_METHODS.serverHubStart]: (input) => serverHub.start(input),
      [NEXUS_WS_METHODS.serverHubStop]: (input) => serverHub.stop(input),
      [NEXUS_WS_METHODS.serverHubLogs]: (input) => serverHub.logs(input),
      [NEXUS_WS_METHODS.signInChecksStatus]: (_input) => signInChecks.status,
      [NEXUS_WS_METHODS.languageServerDefinition]: (input) => languageServers.definition(input),
      [NEXUS_WS_METHODS.languageServerReferences]: (input) => languageServers.references(input),
      [NEXUS_WS_METHODS.subscribeMemoryReport]: (_input) => memoryReports.reports,
      [NEXUS_WS_METHODS.folderEnvironmentState]: (input) => folderEnvironment.state(input),
      [NEXUS_WS_METHODS.folderEnvironmentRefresh]: (input) => folderEnvironment.refresh(input),
    });
  }),
);
