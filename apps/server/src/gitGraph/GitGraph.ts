// Fork: the Git graph panel's history of a thread's checkout, with fetch, push, search and its
// uncommitted changes. Each area lives in its own file; this one assembles the service.
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import type {
  GitGraphChangesResult,
  GitGraphCommitChangesInput,
  GitGraphCommitDetails,
  GitGraphCommitDetailsInput,
  GitGraphError,
  GitGraphFetchInput,
  GitGraphLogInput,
  GitGraphLogResult,
  GitGraphPushInput,
  GitGraphPushPreview,
  GitGraphPushPreviewInput,
  GitGraphSearchInput,
  GitGraphSearchResult,
  GitGraphStashChangesInput,
  GitGraphWorkingChanges,
  GitGraphWorkingChangesInput,
} from "@t3tools/contracts";

import * as GitManager from "../git/GitManager.ts";
import { makeChanges } from "./changes.ts";
import { makeHistory } from "./history.ts";
import { makeRemote } from "./remote.ts";
import { makeRunner } from "./runner.ts";

/** Writes messages for uncommitted changes and announces that they changed; GitManager's in production. */
export class GitGraphWriter extends Context.Service<
  GitGraphWriter,
  {
    readonly generateChangesMessage: GitManager.GitManager["Service"]["generateChangesMessage"];
    readonly invalidateStatus: (cwd: string) => Effect.Effect<void>;
  }
>()("t3/gitGraph/GitGraph/GitGraphWriter") {}

export const layerWriter = Layer.effect(
  GitGraphWriter,
  Effect.map(GitManager.GitManager, (gitManager) =>
    GitGraphWriter.of({
      generateChangesMessage: gitManager.generateChangesMessage,
      invalidateStatus: gitManager.invalidateStatus,
    }),
  ),
);

export class GitGraph extends Context.Service<
  GitGraph,
  {
    readonly log: (input: GitGraphLogInput) => Effect.Effect<GitGraphLogResult, GitGraphError>;
    readonly commitDetails: (
      input: GitGraphCommitDetailsInput,
    ) => Effect.Effect<GitGraphCommitDetails, GitGraphError>;
    readonly search: (
      input: GitGraphSearchInput,
    ) => Effect.Effect<GitGraphSearchResult, GitGraphError>;
    readonly fetch: (input: GitGraphFetchInput) => Effect.Effect<void, GitGraphError>;
    readonly pushPreview: (
      input: GitGraphPushPreviewInput,
    ) => Effect.Effect<GitGraphPushPreview, GitGraphError>;
    readonly push: (input: GitGraphPushInput) => Effect.Effect<void, GitGraphError>;
    readonly workingChanges: (
      input: GitGraphWorkingChangesInput,
    ) => Effect.Effect<GitGraphWorkingChanges, GitGraphError>;
    /** Commits with a message the source control writer model writes from the changes. */
    readonly commitChanges: (
      input: GitGraphCommitChangesInput,
    ) => Effect.Effect<GitGraphChangesResult, GitGraphError>;
    /** Stashes every change, untracked files included, under a generated message. */
    readonly stashChanges: (
      input: GitGraphStashChangesInput,
    ) => Effect.Effect<GitGraphChangesResult, GitGraphError>;
  }
>()("t3/gitGraph/GitGraph") {}

const make = Effect.gen(function* () {
  const runner = yield* makeRunner;
  const writer = yield* GitGraphWriter;
  return GitGraph.of({
    ...makeHistory(runner),
    ...makeRemote(runner),
    ...makeChanges(runner, writer),
  });
});

export const layer = Layer.effect(GitGraph, make);
